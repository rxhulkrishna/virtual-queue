import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { fixture } from './fixture.js'
import { openRepository } from '../backend/repositories/tickets.js'
import { createBootstrap } from '../backend/services/bootstrap.js'

const secret = () => randomBytes(32).toString('hex')
const request = (url, path, body, token, extra = {}) => fetch(url + '/api/' + path, {
  method: 'POST', body: JSON.stringify(body),
  headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }), ...extra }
})
async function post(url, path, body, token, status = 200) {
  const response = await request(url, path, body, token)
  const data = await response.json()
  assert.equal(response.status, status, path + ' ' + (data.error ?? ''))
  return data
}
const platform = 'admin/platform'
const bootstrap = 'admin/bootstrap'
const setupFile = app => app.database + '.admin-setup.txt'
const readToken = app => new URL(readFileSync(setupFile(app), 'utf8').trim()).hash.slice(1)
async function local(t, env = {}) {
  const app = await fixture({ STAFF_KEY: '', QUEUE_PILOT_CONFIG: '', ...env })
  t.after(() => app.close())
  return app
}

test('bootstrap requires a private, expiring local link and only one account wins across processes', async t => {
  const app = await local(t)
  const url = await app.start()
  const file = setupFile(app)
  assert.equal(statSync(file).mode & 0o777, 0o600)
  const original = readToken(app)
  assert.equal(readFileSync(file, 'utf8').trim(), url + '/admin#' + original)
  assert.equal((await fetch(url + '/data/test.db.admin-setup.txt')).status, 404)
  const credentials = { username: 'owner', password: secret() }
  await post(url, platform, {}, null, 401)
  await post(url, bootstrap, credentials, null, 400)
  await post(url, bootstrap, { ...credentials, token: secret() }, null, 410)
  const db = new DatabaseSync(app.database)
  try { db.exec('UPDATE platform SET expiresAt=unixepoch()') } finally { db.close() }
  await post(url, bootstrap, { ...credentials, token: original }, null, 410)
  const second = await app.start()
  const token = readToken(app)
  assert.notEqual(token, original)
  const responses = await Promise.all([url, second].map(base => request(base, bootstrap, { ...credentials, token })))
  assert.deepEqual(responses.map(r => r.status).sort(), [200,410])
  assert.equal(existsSync(file), false)
  await app.stop()
  const restart = await app.start()
  assert.equal(existsSync(file), false)
  await post(restart, bootstrap, { ...credentials, token }, null, 410)
  const owner = await post(restart, 'staff/login', credentials)
  assert.equal(owner.role, 'product')
  assert.deepEqual(owner.queues, [])
  await post(restart, 'staff/queue', {}, owner.token, 403)
  await post(restart, 'admin/settings', {}, owner.token, 403)
  const snapshot = await post(restart, platform, {}, owner.token)
  assert.deepEqual(snapshot.companies, [])
  assert.deepEqual(snapshot.accounts, [])
  await post(restart, platform, { action: 'disable', username: 'owner', revision: snapshot.revision }, owner.token, 403)
})

test('bootstrap refuses a symlink and preserves the unrelated target', async t => {
  const app = await local(t)
  const repo = openRepository(app.database)
  t.after(() => repo.close())
  const other = app.database + '.other'
  writeFileSync(other, 'untouched')
  symlinkSync(other, setupFile(app))
  assert.throws(() => createBootstrap(repo, app.database).prepare('http://127.0.0.1:3000'))
  assert.equal(readFileSync(other, 'utf8'), 'untouched')
})

test('product admin changes are isolated from company and staff permissions, replay safe and session revoking', async t => {
  const key = secret()
  const app = await local(t, { STAFF_KEY: key })
  const url = await app.start()
  const second = await app.start()
  await post(url, platform, {}, key, 403)
  const visitor = { key: secret() }
  const ticket = await post(url, 'join', visitor)
  const credentials = { username: 'owner', password: secret() }
  await post(url, bootstrap, { ...credentials, token: readToken(app) })
  assert.equal((await post(url, 'ticket', visitor)).id, ticket.id)
  const repo = openRepository(app.database)
  try { assert.ok(repo.installed()) } finally { repo.close() }
  const owner = await post(url, 'staff/login', credentials)
  const read = () => post(url, platform, {}, owner.token)
  const save = async (body, expected = 200) =>
    post(url, platform, { revision: (await read()).revision, ...body }, owner.token, expected)
  const make = { action: 'company', companyId: 'north', label: 'North Clinic', username: 'manager', revision: (await read()).revision }
  const attempts = await Promise.all([url, second].map(base => request(base, platform, make, owner.token)))
  assert.deepEqual(attempts.map(r => r.status).sort(), [200,409])
  const created = await attempts.find(response => response.ok).json()
  assert.ok(created.setupToken)
  assert.equal(created.accounts.length, 1)
  assert.equal(created.accounts[0].status, 'pending')
  assert.equal(created.companies.filter(c => c.id === 'north').length, 1)
  await save({ action: 'company', username: 'manager', companyId: 'rollback', label: 'Duplicate username' }, 400)
  assert.ok(!(await read()).companies.some(c => c.id === 'rollback'))
  const adminLink = await save({ action: 'reissue', username: 'manager' })
  await post(url, 'setup', { token: created.setupToken, password: secret() }, null, 410)
  const activate = async (token, username) => {
    const password = secret()
    await post(url, 'setup', { token, password })
    return (await post(url, 'staff/login', { username, password })).token
  }
  const admin = await activate(adminLink.setupToken, 'manager')
  const scoped = await post(url, platform, { role: 'product' }, admin)
  assert.deepEqual(scoped.companies.map(c => c.id), ['north'])
  assert.deepEqual(scoped.accounts, [])
  await post(url, platform, { action: 'admin', username: 'extra', companyId: 'north', revision: scoped.revision }, admin, 403)
  await save({ action: 'admin', companyId: 'north', username: 'backup.admin' })
  await save({ action: 'staff', username: 'worker', companyId: 'north', queues: ['main'] }, 403)
  await post(url, platform, { action: 'staff', username: 'worker', queues: ['main'], revision: scoped.revision }, admin, 400)
  const localAdmin = await activate((await save({ action: 'admin', companyId: 'demo-company', username: 'supervisor' })).setupToken, 'supervisor')
  const team = async body => post(url, platform, { revision: (await post(url, platform, {}, localAdmin)).revision, ...body }, localAdmin)
  const staffLink = await team({ action: 'staff', username: 'worker', companyId: 'demo-company', queues: ['main'] })
  const staff = await activate(staffLink.setupToken, 'worker')
  await post(url, platform, {}, staff, 403)
  await save({ action: 'assign', username: 'worker', queues: ['main'] }, 403)
  await team({ action: 'assign', username: 'worker', queues: ['main'] })
  await post(url, 'staff/profile', {}, staff, 401)
  const result = await save({ action: 'disable', username: 'manager' })
  assert.equal(result.accounts.find(a => a.username === 'manager').status, 'disabled')
  await post(second, 'staff/profile', {}, admin, 401)
  assert.doesNotMatch(JSON.stringify(await read()), /verifier|token|salt|password|setupHash/i)
  const browser = await request(url, 'staff/login', { ...credentials, sessionCookie: true }, null, { origin: url })
  const cookie = browser.headers.get('set-cookie').split(';')[0]
  assert.equal((await request(url, platform, {}, null, { cookie, origin: 'https://other.example' })).status, 403)
  assert.equal((await request(url, platform, {}, null, { cookie, origin: url, 'x-staff-username': 'wrong' })).status, 401)
  assert.equal((await request(url, platform, {}, null, { cookie, origin: url, 'x-staff-username': 'owner' })).status, 200)
})

test('version 11 migration keeps account memberships and pending setup credentials', async t => {
  const app = await local(t)
  const legacy = new DatabaseSync(app.database)
  const hash = secret()
  try {
    const dir = new URL('../backend/database/migrations/', import.meta.url)
    for (const file of readdirSync(dir).sort().slice(0, 11)) legacy.exec(readFileSync(new URL(file, dir), 'utf8'))
    legacy.exec("PRAGMA user_version=11; INSERT INTO installation VALUES(1,'pilot')")
    legacy.prepare(`INSERT INTO accounts(username,role,companyId,setupHash,setupExpiresAt)
      VALUES('worker','staff','demo-company',?,unixepoch()+3600)`).run(hash)
    legacy.exec("INSERT INTO staff_queues VALUES ('worker','main')")
  } finally { legacy.close() }
  const repo = openRepository(app.database)
  try {
    assert.equal(repo.pendingSetup(hash).username, 'worker')
    assert.deepEqual(repo.allowedQueues(repo.account('worker')), ['main'])
  } finally { repo.close() }
})
