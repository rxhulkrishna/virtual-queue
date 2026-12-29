import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { fixture } from './fixture.js'

const key = () => randomBytes(32).toString('hex')
const location = { id: 'central', label: 'Central' }
const desk = { id: 'desk', label: 'Desk 1', location: location.id }
const queue = { id: 'north-sales', label: 'Sales', location: location.id, ticketPrefix: 'S',
  enabled: true, joinCodeRequired: false, allowJoinWhilePaused: false, capacity: 1, returnSeconds: 90, counters: ['desk'] }

async function application(t) {
  const app = await fixture({ STAFF_KEY: '', QUEUE_PILOT_CONFIG: '' })
  t.after(() => app.close())
  const provision = id => execFileSync(process.execPath, ['backend/operator.js', 'company', id, id, id], {
    env: { ...process.env, QUEUE_DB: app.database, QUEUE_PILOT_CONFIG: '' }, encoding: 'utf8'
  }).trim().split('#')[1]
  const first = provision('north')
  const second = provision('south')
  const servers = await Promise.all([app.start(), app.start()])
  async function post(route, body, token, expected = 200, server = 0) {
    const res = await fetch(servers[server] + '/api/' + route, {
      method: 'POST', body: JSON.stringify(body),
      headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) }
    })
    const data = await res.json()
    if (expected) assert.equal(res.status, expected, route + ' ' + (data.error || ''))
    return expected ? data : res.status
  }
  async function activate(token) {
    const password = key()
    const { username } = await post('setup', { token, password })
    return (await post('staff/login', { username, password })).token
  }
  const north = await activate(first)
  const south = await activate(second)
  const settings = (body = {}, status = 200, server = 0) => post('admin/settings', body, north, status, server)
  const add = (action, value, revision) => settings({ action, value, revision, create: true })
  await add('location', location, 0)
  await add('counter', desk, 1)
  await add('queue', queue, 2)
  return { app, servers, north, south, settings, post, add }
}

test('settings isolate companies, serialize competing edits and retain staff capacity changes', async t => {
  const { settings, south, north, post, app, servers } = await application(t)
  await post('admin/settings', {}, null, 401)
  const foreign = body => post('admin/settings', body, south)
  assert.deepEqual((await foreign({ companyId: 'north' })).locations, [])
  await foreign({ action: 'location', create: true, value: location, revision: 0 })
  await foreign({ action: 'counter', create: true, value: desk, revision: 1 })
  for (const create of [true,false]) {
    await post('admin/settings', { action: 'queue', create, value: queue, revision: 2 }, south, create ? 409 : 404)
  }
  await post('staff/queue', { queue: queue.id }, south, 403)
  const edit = label => ({ action: 'location', revision: 3, value: { ...location, label } })
  const results = await Promise.all([settings(edit('One'), 0), settings(edit('Two'), 0, 1)])
  assert.deepEqual(results.toSorted(), [200,409])
  const label = results[0] === 200 ? 'One' : 'Two'
  const saved = await settings()
  assert.equal(saved.revision, 4)
  assert.equal(saved.locations[0].label, label)
  assert.deepEqual(await settings(edit(label)), saved)
  assert.equal((await post('display', { queue: queue.id })).location, label)
  await post('staff/intake', { queue: queue.id, revision: 0, action: 'capacity', capacity: 6 }, north)
  await settings({ action: 'queue', revision: 4, value: queue }, 409)
  await app.stop()
  servers[0] = await app.start()
  assert.equal((await settings()).queues[0].capacity, 6)
  assert.equal((await settings()).locations[0].label, label)
})

test('queue changes protect live visits, shared counters and recovered receipts', async t => {
  const { settings, add, post, north } = await application(t)
  const target = { queue: queue.id }
  const edit = (changes, status, revision = 5) =>
    settings({ action: 'queue', revision, value: { ...queue, ...changes } }, status)
  await add('counter', { ...desk, id: 'other', label: 'Desk 2' }, 3)
  await add('queue', { ...queue, id: 'second' }, 4)
  for (const change of [{ counters: [] }, { counters: ['unknown'] }, { returnSeconds: 0 }, { ticketPrefix: 'ab' }]) {
    await edit(change, 400)
  }
  const ticket = { ...target, key: key() }
  const { id } = await post('join', ticket)
  await edit({ enabled: false }, 409)
  await edit({ ticketPrefix: 'B' }, 409)
  await post('join', { ...target, key: key() }, null, 409)
  await post('staff/call', { ...target, head: id }, north)
  await edit({ counters: ['other'] }, 409)
  const shared = await post('staff/queue', { queue: 'second' }, north)
  assert.equal(shared.counters[0].busy, true)
  assert.equal(shared.active, null)
  await post('staff/visit', { ...target, action: 'cancelled', id }, north)
  await edit({ enabled: false, ticketPrefix: 'B' }, 200)
  await post('display', target, null, 404)
  const receipt = await post('ticket', ticket)
  assert.equal(receipt.status, 'cancelled')
  assert.equal(receipt.ticketPrefix, 'S')
  await edit({ ticketPrefix: 'B', counters: ['other'], joinCodeRequired: true }, 200, 6)
  await post('join', { ...target, key: key() }, null, 403)
  const dashboard = await post('staff/queue', target, north)
  assert.equal(dashboard.counter, 'other')
  assert.equal(dashboard.ticketPrefix, 'B')
})
