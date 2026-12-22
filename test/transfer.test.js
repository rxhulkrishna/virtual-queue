import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { fixture } from './fixture.js'

const token = () => randomBytes(32).toString('hex')
const source = 'counter-1'
const target = 'counter-2'
const third = 'counter-3'
const move = (id, counter = source, destination = target) => ({ id, queue: 'main', counter, destination, requestId: token() })

async function servers(t) {
  const main = {
    id: 'main', company: 'demo-company', location: 'demo-location', locationLabel: 'Test venue',
    label: 'Main service', counters: [source, target, third].map(id => ({ id, label: id }))
  }
  const credentials = { username: 'operator', password: token() }
  const config = {
    queues: [main, { ...main, id: 'sibling' }, { ...main, id: 'other', company: 'other' }],
    staff: [{ ...credentials, queues: ['main', 'sibling'] }]
  }
  const app = await fixture({ QUEUE_PILOT_CONFIG: JSON.stringify(config) })
  t.after(() => app.close())
  const urls = await Promise.all([app.start(), app.start()])
  let auth
  async function request(path, body, server = 0) {
    return fetch(urls[server] + '/api/' + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(auth && { Authorization: 'Bearer ' + auth }) },
      body: JSON.stringify(body)
    })
  }
  async function post(path, body = {}, status = 200, server = 0) {
    const response = await request(path, body, server)
    assert.equal(response.status, status, path)
    return response.json()
  }
  await post('staff/transfer', move(1), 401)
  await post('staff/announce', {}, 401)
  auth = (await post('staff/login', credentials)).token
  return { app, post, request }
}

test('transfer preserves called and in-service tickets and records retries only once', async t => {
  const { app, post } = await servers(t)
  const visitor = { key: token() }
  const { id, number } = await post('join', visitor)
  const second = await post('join', { key: token() })
  const transfer = move(id)
  await post('staff/transfer', transfer, 409)
  await post('staff/call', { head: id, requestId: token() })
  await post('staff/visit', { id, action: 'recall' })
  const before = await post('staff/queue')
  const prior = await post('ticket', visitor)
  const code = prior.arrivalCode
  const metrics = await post('staff/metrics')
  assert.ok(code)
  for (const field of Object.keys(transfer)) await post('staff/transfer', { ...transfer, [field]: undefined }, 400)
  await post('staff/transfer', { ...transfer, requestId: 'bad' }, 400)
  await post('staff/transfer', { ...transfer, queue: 'other' }, 403)
  await post('staff/transfer', { ...transfer, queue: 'sibling' }, 404)
  await post('staff/transfer', move(id, source, 'unknown'), 404)
  await post('staff/transfer', move(id, source, source), 409)
  await post('staff/pause', { counter: target, paused: true })
  await post('staff/transfer', transfer, 409)
  await post('staff/pause', { counter: target, paused: false })
  const sibling = await post('join', { key: token(), queue: 'sibling' })
  await post('staff/call', { queue: 'sibling', counter: target, head: sibling.id })
  await post('staff/transfer', transfer, 409)
  await post('staff/visit', { queue: 'sibling', counter: target, id: sibling.id, action: 'cancelled' })
  await post('staff/pause', { paused: true })
  const responses = await Promise.all([0, 1].map(server => post('staff/transfer', transfer, 200, server)))
  assert.deepEqual(responses, [{ id, number }, { id, number }])
  const after = await post('staff/queue', { counter: target })
  assert.deepEqual(after.active, before.active)
  assert.deepEqual(after.waiting, before.waiting)
  assert.equal(after.waiting[0].id, second.id)
  assert.equal((await post('staff/queue')).active, null)
  assert.deepEqual((await post('display')).calls, [{ id: number, counter: target, label: target }])
  const moved = await post('ticket', visitor)
  assert.ok(moved.serverTime >= prior.serverTime)
  assert.deepEqual(moved, { ...prior, serverTime: moved.serverTime, paused: true, counter: target, counterLabel: target })
  await post('staff/transfer', { ...transfer, destination: third }, 409)
  await post('staff/check-in', { code, counter: source }, 409)
  await post('staff/check-in', { code, counter: target })
  const arrived = (await post('staff/queue', { counter: target })).active
  assert.equal(arrived.status, 'arrived')
  await post('staff/transfer', move(id, target, source))
  await post('staff/transfer', transfer)
  assert.deepEqual((await post('staff/queue')).active, arrived)
  assert.equal((await post('staff/metrics')).interventions, metrics.interventions + 2)
  await post('staff/visit', { id, action: 'completed' })
  await post('staff/transfer', move(id), 409)
  await post('staff/transfer', transfer)
  assert.equal((await post('ticket', visitor)).status, 'completed')
  const db = new DatabaseSync(app.database, { readOnly: true })
  try {
    const history = db.prepare('SELECT * FROM ticket_transfers ORDER BY id').all()
    assert.equal(history.length, 2)
    assert.deepEqual(history.map(row => [row.ticketId, row.queueId, row.fromCounterId, row.toCounterId, row.username]),
      [[id, 'main', 1, 2, 'operator'], [id, 'main', 2, 1, 'operator']])
    assert.notEqual(history[0].keyHash, transfer.requestId)
    assert.ok(history[0].transferredAt >= before.serverTime)
    assert.equal(db.prepare('SELECT expiresAt FROM arrival_codes WHERE ticketId=?').get(id).expiresAt, prior.returnBy)
  } finally { db.close() }
})

test('competing transfers and calls cannot double-book or move the same active ticket twice', async t => {
  const { post, request } = await servers(t)
  const first = await post('join', { key: token() })
  const second = await post('join', { key: token() })
  await post('staff/call', { head: first.id, counter: source, requestId: token() })
  const moves = await Promise.all([target, third].map((destination, i) =>
    request('staff/transfer', move(first.id, source, destination), i)))
  assert.deepEqual(moves.map(result => result.status).sort(), [200, 409])
  const winner = moves[0].ok ? target : third
  const race = await Promise.all([
    request('staff/transfer', move(first.id, winner, source), 0),
    request('staff/call', { head: second.id, counter: source, requestId: token() }, 1)
  ])
  assert.deepEqual(race.map(result => result.status).sort(), [200, 409])
  const dashboard = await post('staff/queue')
  assert.equal(dashboard.active.id, race[0].ok ? first.id : second.id)
  assert.deepEqual(dashboard.waiting.map(row => row.id), race[0].ok ? [second.id] : [])
  assert.equal((await post('staff/queue', { counter: winner })).active?.id, race[0].ok ? undefined : first.id)
})

test('display announcements are scoped, opt-in and retry safe across concurrent servers', async t => {
  const { post, request } = await servers(t)
  const visitor = { key: token() }
  await post('join', { queue: 'sibling', key: token() })
  const { id, number } = await post('join', visitor)
  assert.notEqual(number, id)
  const replay = { id, queue: 'main', counter: source, requestId: token() }
  const board = async () => (await post('display')).announcements
  const version = async path => (await request(path, visitor)).headers.get('x-queue-version')
  const race = (path, body) => Promise.all([0, 1].map(i => post(path, body, 200, i)))
  await post('staff/announce', replay, 409)
  await post('staff/announce', { ...replay, queue: 'other' }, 403)
  await post('staff/announce', { ...replay, requestId: 'bad' }, 400)
  await post('staff/call', { head: id, announce: 'true' }, 400)
  await race('staff/call', { head: id, requestId: token(), announce: true })
  const initial = await post('display')
  const [first] = initial.announcements
  assert.deepEqual(initial.announcements, [{ eventId: 1, number, label: source, kind: 'call', at: first.at }])
  assert.ok(first.at > 0 && first.at <= initial.serverTime)
  assert.deepEqual((await post('display', { queue: 'sibling' })).announcements, [])
  const before = await post('ticket', visitor)
  assert.equal(before.recalledAt, null)
  const displayVersion = await version('display')
  const privateVersion = await version('ticket')
  assert.deepEqual(await race('staff/announce', replay), [{ announced: true }, { announced: true }])
  assert.notEqual(await version('display'), displayVersion)
  assert.equal(await version('ticket'), privateVersion)
  assert.equal((await post('ticket', visitor)).returnBy, before.returnBy)
  assert.deepEqual((await board()).map(e => e.kind), ['call', 'manual'])
  await post('staff/announce', { ...replay, counter: target }, 409)
  await post('staff/announce', { ...replay, counter: target, requestId: token() }, 409)
  await race('staff/visit', { id, action: 'recall', announce: true })
  const [recall] = await board()
  assert.equal(recall.at, (await post('ticket', visitor)).recalledAt)
  assert.deepEqual((await board()).map(e => e.kind), ['recall'])
  const [announcement, transfer] = await Promise.all([
    request('staff/announce', { ...replay, requestId: token() }),
    request('staff/transfer', move(id), 1)
  ])
  assert.ok([200, 409].includes(announcement.status))
  assert.equal(transfer.status, 200)
  assert.deepEqual(await board(), [])
  await post('staff/transfer', move(id, target, source))
  await post('staff/announce', replay)
  assert.deepEqual(await board(), [])
  await post('staff/announce', { ...replay, requestId: token() })
  await post('staff/visit', { id, action: 'arrive' })
  assert.deepEqual(await board(), [])
  await post('staff/announce', { ...replay, requestId: token() }, 409)
  const silent = await post('join', { key: token() })
  await post('staff/call', { head: silent.id, counter: target })
  await post('staff/visit', { id: silent.id, counter: target, action: 'recall' })
  assert.deepEqual(await board(), [])
})
