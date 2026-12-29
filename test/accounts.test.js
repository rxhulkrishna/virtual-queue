import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { randomBytes, createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { fixture } from './fixture.js'

const secret = () => randomBytes(32).toString('hex')

async function managed(t) {
  const app = await fixture({ STAFF_KEY: '', QUEUE_PILOT_CONFIG: '' })
  t.after(() => app.close())

  function operator(args, expected = 0, config = '') {
    const result = spawnSync(process.execPath, ['backend/operator.js', ...args], {
      encoding: 'utf8',
      env: { ...process.env, QUEUE_DB: app.database, QUEUE_PILOT_CONFIG: config, QUEUE_ORIGIN: 'https://example.test' }
    })
    assert.equal(result.status, expected, result.stderr)
    return result.stdout.match(/https:\/\/example\.test\/setup#([a-f0-9]{64})/)?.[1]
  }
  async function start() {
    const url = await app.start()
    return async (path, body = {}, token, expected = 200) => {
      const response = await fetch(url + '/api/' + path, {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) },
        body: JSON.stringify(body)
      })
      const data = await response.json()
      if (!expected) return { status: response.status, data }
      assert.equal(response.status, expected, path + ' ' + (data.error ?? ''))
      return data
    }
  }
  return { ...app, operator, start }
}

test('operator setup is expiring, revocable and single use across concurrent servers', async t => {
  const app = await managed(t)
  const original = app.operator(['company', 'north', 'North office', 'owner'])
  assert.ok(original)
  app.operator(['company', 'north', 'North office', 'owner'], 1)
  const [first, second] = await Promise.all([app.start(), app.start()])
  await first('display', {}, null, 404)
  await first('admin/settings', {}, null, 401)
  const password = secret()
  await first('setup', { token: original, password: 'short' }, null, 400)
  const expired = app.operator(['reissue', 'owner'])
  await first('setup', { token: original, password }, null, 410)
  const db = new DatabaseSync(app.database)
  try {
    const row = db.prepare('SELECT setupHash FROM accounts').get()
    assert.equal(row.setupHash, createHash('sha256').update(expired).digest('hex'))
    db.exec('UPDATE accounts SET setupExpiresAt=unixepoch()')
  } finally { db.close() }
  await second('setup', { token: expired, password }, null, 410)
  const token = app.operator(['reissue', 'owner'])
  const results = await Promise.all([first, second].map(post => post('setup', { token, password }, null, 0)))
  assert.deepEqual(results.map(r => r.status).sort(), [200, 410])
  assert.deepEqual(results.find(r => r.status === 200).data, { username: 'owner', role: 'admin', companyId: 'north' })
  app.operator(['reissue', 'owner'], 1)
  const session = await second('staff/login', { username: 'owner', password })
  assert.deepEqual(session.queues, [])
  assert.equal(session.role, 'admin')
  const settings = await first('admin/settings', { companyId: 'demo-company' }, session.token)
  assert.deepEqual(settings.company, { id: 'north', label: 'North office' })
  assert.deepEqual(settings.queues, [])
  await first('staff/queue', { queue: 'main' }, session.token, 403)
})

test('import version 9 once, keep private tickets and restrict staff membership changes to one company', async t => {
  const app = await managed(t)
  const key = secret()
  const legacy = new DatabaseSync(app.database)
  try {
    const dir = new URL('../backend/database/migrations/', import.meta.url)
    for (const file of readdirSync(dir).sort().slice(0, 9)) legacy.exec(readFileSync(new URL(file, dir), 'utf8'))
    legacy.exec('PRAGMA user_version=9')
    legacy.prepare(`INSERT INTO tickets(request_hash,source,status,queueId,position,number,shareable,joinedAt)
      VALUES (?,'visitor','waiting','main',1,1,1,unixepoch())`).run(createHash('sha256').update(key).digest('hex'))
  } finally { legacy.close() }

  const password = secret()
  const config = {
    queues: ['main', 'second', 'other'].map(id => ({
      id, company: id === 'other' ? 'beta' : 'demo-company', location: 'demo-location',
      label: id, locationLabel: 'Office', ticketPrefix: 'Z', counters: [{ id: 'desk', label: 'Desk' }]
    })),
    staff: [{ username: 'legacy', password, queues: ['main'] }]
  }
  app.operator(['company', 'fresh', 'Fresh', 'owner'], 1)
  app.operator(['import'], 0, JSON.stringify(config))
  config.staff[0].password = secret()
  config.queues[0].ticketPrefix = 'B'
  app.operator(['import'], 1, JSON.stringify(config))
  const admin = app.operator(['admin', 'demo-company', 'operator'])
  assert.ok(admin)
  app.operator(['staff', 'demo-company', 'worker', 'other'], 1)
  const token = app.operator(['staff', 'demo-company', 'worker', 'second'])
  const post = await app.start()
  const receipt = await post('ticket', { key })
  assert.equal(receipt.ticketPrefix, 'Z')
  assert.equal(receipt.number, 1)
  const imported = await post('staff/login', { username: 'legacy', password })
  await post('admin/settings', {}, imported.token, 403)
  const credentials = { username: 'worker', password: secret() }
  await post('setup', { token, password: credentials.password })
  const worker = await post('staff/login', credentials)
  assert.deepEqual(worker.queues.map(q => q.id), ['second'])
  await post('staff/queue', { queue: 'main' }, worker.token, 403)
  await post('admin/settings', { role: 'admin' }, worker.token, 403)
  app.operator(['assign', 'worker', 'other'], 1)
  await post('staff/queue', { queue: 'second' }, worker.token)
  app.operator(['assign', 'worker', 'main'])
  await post('staff/profile', {}, worker.token, 401)
  const updated = await post('staff/login', credentials)
  assert.deepEqual(updated.queues.map(q => q.id), ['main'])
  const desk = await post('staff/queue', { queue: 'main' }, updated.token)
  await post('staff/call', { queue: 'main', counter: 'desk', head: desk.waiting[0].id }, updated.token)
  assert.equal((await post('ticket', { key })).status, 'called')
  app.operator(['disable', 'worker'])
  await post('staff/profile', {}, updated.token, 401)
  await post('staff/login', credentials, null, 401)
  await app.stop()
  const again = await app.start()
  assert.equal((await again('ticket', { key })).status, 'called')
  await again('staff/login', credentials, null, 401)
})
