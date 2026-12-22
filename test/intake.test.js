import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import test from 'node:test'
import { fixture } from './fixture.js'

const token = () => randomBytes(32).toString('hex')

async function start(t) {
  const app = await fixture()
  t.after(() => app.close())
  let servers = await Promise.all([app.start(), app.start()])
  async function request(path, body, { server = 0, auth = path.startsWith('staff/') ? app.key : null } = {}) {
    const response = await fetch(servers[server] + '/api/' + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(auth && { Authorization: 'Bearer ' + auth }) },
      body: JSON.stringify(body)
    })
    return { status: response.status, data: await response.json() }
  }
  async function post(path, body = {}, { status = 200, ...options } = {}) {
    const result = await request(path, body, options)
    assert.equal(result.status, status, path)
    return result.data
  }
  return { post, request, async restart() {
    await app.stop()
    servers = await Promise.all([app.start(), app.start()])
  } }
}

test('capacity and end of service are authoritative across joins, retries and restarts', async t => {
  const { post, request, restart } = await start(t)
  const intake = (action, revision, fields = {}, options) => post('staff/intake', { action, revision, ...fields }, options)
  await intake('end', 0, {}, { status: 409 })
  await intake('capacity', 0, { capacity: 0 }, { status: 400 })
  const replaced = await post('staff/join-code')
  const { code } = await post('staff/join-code')
  assert.equal((await post('display')).joinCodeValid, undefined)
  const display = await post('display', { joinCode: code })
  assert.equal(display.joinCodeValid, true)
  assert.ok(!JSON.stringify(display).includes(code))
  for (const joinCode of [replaced.code, 'bad', null, 123, {}]) {
    const board = await post('display', { joinCode })
    assert.equal(board.joinCodeValid, false)
    assert.equal(board.count, 0)
  }
  const limit = await intake('capacity', 0, { capacity: 1 })
  assert.equal(limit.intake.revision, 1)
  assert.deepEqual(await intake('capacity', 0, { capacity: 1 }, { server: 1 }), limit)
  await intake('capacity', 0, { capacity: null }, { status: 409 })

  const entry = [
    { path: 'join', key: token() },
    { path: 'staff/walk-in', key: token() }
  ]
  const competing = await Promise.all(entry.map(({ path, key }, server) => request(path, { key }, { server })))
  assert.deepEqual(competing.map(item => item.status).sort(), [200, 409])
  const winningIndex = competing.findIndex(item => item.status === 200)
  const winner = competing[winningIndex].data
  assert.equal((await post('display')).intake.full, true)
  assert.equal((await post(entry[winningIndex].path, { key: entry[winningIndex].key }, { server: 1 })).id, winner.id)
  await post('staff/call', { head: winner.id, requestId: token() })
  assert.equal((await post('display')).intake.full, false)
  const secondKey = token()
  const second = await post('join', { key: secondKey })

  const message = 'Returns tomorrow at 9 am.'
  const closed = await intake('close', 1, { message })
  assert.equal(closed.intake.state, 'draining')
  assert.deepEqual(await intake('close', 1, { message }, { server: 1 }), closed)
  await post('join', { key: token() }, { status: 409 })
  await post('staff/walk-in', { key: token() }, { status: 409 })
  assert.equal((await post('join', { key: secondKey })).id, second.id)
  await intake('end', 2, {}, { status: 409 })
  await post('staff/call', { head: second.id, counter: 'counter-2', requestId: token() })
  await intake('end', 2, {}, { status: 409 })
  await post('staff/visit', { id: winner.id, action: 'arrive' })
  await post('staff/visit', { id: winner.id, action: 'completed' })
  await intake('end', 2, {}, { status: 409 })
  await post('staff/visit', { id: second.id, counter: 'counter-2', action: 'arrive' })
  await intake('end', 2, {}, { status: 409 })
  await post('staff/visit', { id: second.id, counter: 'counter-2', action: 'completed' })

  const ended = await intake('end', 2)
  assert.equal(ended.intake.state, 'ended')
  await restart()
  assert.deepEqual(await intake('end', 2), ended)
  assert.deepEqual((await post('display')).intake, { state: 'ended', capacity: 1, full: false, message, revision: 3 })
  assert.equal((await post('ticket', { key: entry[winningIndex].key })).status, 'completed')
  await post('join', { key: token() }, { status: 409 })
  await post('staff/join-code', {}, { status: 409 })

  await intake('close', 3, {}, { status: 409 })
  await post('staff/pause', { paused: true, message: 'Staff break' })
  const reopened = await intake('open', 3)
  assert.equal(reopened.intake.message, '')
  assert.equal(reopened.intake.state, 'open')
  assert.equal((await post('display', { joinCode: code })).joinCodeValid, false)
  assert.equal((await post('staff/queue')).paused, true)
  await post('join', { key: token() }, { status: 409 })
  await post('staff/pause', { paused: false })
  await post('join', { key: token(), joinCode: code }, { status: 409 })
  assert.equal((await post('join', { key: token() })).number, second.number + 1)
})

test('staff intake rejects unauthorised, invalid and conflicting settings across servers', async t => {
  const { post, request } = await start(t)
  const change = { action: 'capacity', capacity: 1, revision: 0 }
  await post('staff/intake', change, { auth: null, status: 401 })
  await post('staff/intake', { ...change, queue: 'other' }, { status: 403 })
  for (const invalid of [
    { action: 'unknown' }, { revision: undefined }, { revision: -1 }, { action: 'close', message: 'x'.repeat(161) },
    { capacity: undefined }, { capacity: -1 }, { capacity: 0.5 }, { capacity: '3' }, { capacity: Number.MAX_SAFE_INTEGER + 1 }
  ]) await post('staff/intake', { ...change, ...invalid }, { status: 400 })
  const results = await Promise.all([1, 2].map((capacity, server) =>
    request('staff/intake', { ...change, capacity }, { server })))
  assert.deepEqual(results.map(result => result.status).sort(), [200, 409])
  const current = (await post('staff/queue')).intake
  assert.equal(current.revision, 1)
  assert.deepEqual(current, results.find(result => result.status === 200).data.intake)
  assert.deepEqual((await post('display')).intake, current)
  await post('staff/intake', { ...change, revision: 1, capacity: null })
  const walkIn = { key: token() }
  const first = await post('staff/walk-in', walkIn)
  const second = await post('join', { key: token() })
  const reduced = await post('staff/intake', { ...change, revision: 2 })
  assert.equal(reduced.intake.full, true)
  assert.deepEqual((await post('staff/queue')).waiting.map(row => row.id), [first.id, second.id])
  assert.deepEqual(await post('staff/walk-in', walkIn), first)
  await post('staff/walk-in', { key: token() }, { status: 409 })
  await post('staff/visit', { id: first.id, action: 'leave' })
  assert.equal((await post('display')).intake.full, true)
  await post('staff/visit', { id: second.id, action: 'leave' })
  assert.equal((await post('display')).intake.full, false)
})

test('counter changes serialize last-counter warnings and preserve existing tickets through closure', async t => {
  const { post, request, restart } = await start(t)
  const visitor = { key: token() }
  const first = await post('join', visitor)
  const walkIn = { key: token() }
  const second = await post('staff/walk-in', walkIn)
  const pause = { paused: true, reason: 'Restocking', confirmLast: false, revision: 0 }
  const changes = await Promise.all(['counter-1', 'counter-2'].map((counter, server) =>
    request('staff/pause', { ...pause, counter }, { server })))
  assert.deepEqual(changes.map(r => r.status).sort(), [200, 409])
  const desk = await post('staff/queue')
  const paused = desk.counters.find(c => c.paused)
  const counter = desk.counters.find(c => !c.paused).id
  assert.equal(paused.reason, pause.reason)
  await post('staff/call', { head: first.id, counter })
  assert.equal((await post('display')).availability.available, 1)
  await post('join', { key: token() }) // The only staffed counter is occupied.
  const close = { counter, paused: false, closed: true, revision: 0, confirmLast: true }
  await post('staff/pause', close)
  await post('staff/pause', close, { server: 1 })
  await restart()
  const state = await post('display')
  assert.deepEqual(state.availability, {
    total: 2, available: 0, paused: 1, closed: 1, blocked: true, allowJoinWhilePaused: false
  })
  assert.ok(!JSON.stringify(state).includes(pause.reason))
  assert.equal((await post('join', visitor)).id, first.id)
  assert.deepEqual(await post('staff/walk-in', walkIn), second)
  for (const path of ['join', 'staff/walk-in']) await post(path, { key: token() }, { status: 409 })
  const called = await post('ticket', visitor)
  assert.equal(called.availability.blocked, true)
  await post('staff/check-in', { counter, code: called.arrivalCode })
  await post('staff/visit', { counter, id: first.id, action: 'completed' })
  await post('staff/call', { counter, head: second.id }, { status: 409 })
  await post('staff/pause', { counter: paused.id, paused: false, revision: paused.revision })
  await post('staff/call', { counter: paused.id, head: second.id })
  await post('staff/transfer', { queue: 'main', id: second.id, counter: paused.id,
    destination: counter, requestId: token() }, { status: 409 })
  await post('staff/pause', { paused: true })
  await post('staff/pause', { counter, paused: false, closed: false, revision: 1 })
  assert.equal((await post('display')).paused, true)
  await post('join', { key: token() }, { status: 409 })
  await post('staff/pause', { paused: false })
  await post('staff/intake', { revision: 0, action: 'close' })
  await post('staff/pause', { counter, paused: true })
  await post('staff/pause', { counter, paused: false })
  assert.equal((await post('display')).intake.state, 'draining')
  await post('join', { key: token() }, { status: 409 })
})

test('timed breaks reject malformed and competing edits and retries preserve the original deadline', async t => {
  const { post, request } = await start(t)
  const counter = 'counter-1'
  const pause = { counter, paused: true, durationMinutes: 10, reason: 'Break', revision: 0 }
  for (const invalid of [{ durationMinutes: 0 }, { durationMinutes: 1441 }, { durationMinutes: 1.5 },
    { closed: true }, { reason: 'x'.repeat(161) }, { counter: undefined }, { confirmLast: 1 }, { revision: undefined }]) {
    await post('staff/pause', { ...pause, ...invalid }, { status: 400 })
  }
  const other = { ...pause, reason: 'Maintenance', durationMinutes: 20 }
  const changes = await Promise.all([pause, other].map((edit, server) => request('staff/pause', edit, { server })))
  assert.deepEqual(changes.map(r => r.status).sort(), [200, 409])
  const won = changes[0].status === 200 ? pause : other
  const before = (await post('staff/queue')).counters[0]
  assert.equal(before.reason, won.reason)
  await post('staff/pause', won)
  const after = (await post('staff/queue')).counters[0]
  assert.equal(after.revision, 1)
  assert.equal(after.resumeAt, before.resumeAt)
})
