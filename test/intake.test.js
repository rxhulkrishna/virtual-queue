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
