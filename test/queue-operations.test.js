import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { fixture } from './fixture.js'

const token = () => randomBytes(32).toString('hex')

async function start(t, env) {
  const app = await fixture(env)
  t.after(() => app.close())
  let servers = await Promise.all([app.start(), app.start()])
  async function request(path, body, { server = 0, auth = app.key } = {}) {
    const response = await fetch(servers[server] + '/api/' + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(auth && { Authorization: 'Bearer ' + auth }) },
      body: JSON.stringify(body)
    })
    return { status: response.status, data: await response.json() }
  }
  async function post(path, body = {}, { status = 200, ...options } = {}) {
    const result = await request(path, body, options)
    assert.equal(result.status, status, path + ': ' + JSON.stringify(result.data))
    return result.data
  }
  return { app, post, request, async restart() {
    await app.stop()
    servers = await Promise.all([app.start(), app.start()])
  } }
}

test('capacity and end of service are authoritative across joins, retries and restarts', async t => {
  const { post, request, restart } = await start(t)
  const intake = (action, revision, fields = {}, options) => post('staff/intake', { action, revision, ...fields }, options)
  await intake('end', 0, {}, { status: 409 })
  await intake('capacity', 0, { capacity: 0 }, { status: 400 })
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
  await post('staff/visit', { id: second.id, counter: 'counter-2', action: 'cancelled' })

  const ended = await intake('end', 2)
  assert.equal(ended.intake.state, 'ended')
  await restart()
  assert.deepEqual(await intake('end', 2), ended)
  assert.deepEqual((await post('display')).intake, { state: 'ended', capacity: 1, full: false, message, revision: 3 })
  assert.equal((await post('ticket', { key: entry[winningIndex].key })).status, 'completed')
  await post('join', { key: token() }, { status: 409 })
  await post('staff/join-code', {}, { status: 409 })

  const reopened = await intake('open', 3)
  assert.equal(reopened.intake.message, '')
  assert.equal(reopened.intake.state, 'open')
  assert.equal((await post('join', { key: token() })).number, second.number + 1)
})

test('walk-in tracking rotation and direct transfer preserve identity and invalidate old credentials', async t => {
  const venue = { company: 'demo-company', location: 'demo-location', locationLabel: 'Demo location' }
  const queue = (id, label, seats) => ({ ...venue, id, label, counters: seats.map(n => ({ id: 'counter-' + n, label: 'Counter ' + n })) })
  const config = { queues: [queue('main', 'General service', [1, 2]), queue('specialist', 'Specialist service', [2, 3])], staff: [] }
  const { app, post, request, restart } = await start(t, { QUEUE_PILOT_CONFIG: JSON.stringify(config) })
  const visitor = await post('join', { key: token() })
  const original = token()
  const walk = await post('staff/walk-in', { key: original })
  assert.equal(walk.trackingVersion, 0)
  const before = await post('ticket', { key: original })
  const replacement = { id: walk.id, key: token(), trackingVersion: 0, verified: true }
  await post('staff/walk-in/reissue', { ...replacement, verified: false }, { status: 400 })
  await post('staff/walk-in/reissue', replacement, { auth: null, status: 401 })
  await post('staff/walk-in/reissue', { ...replacement, queue: 'specialist' }, { status: 403 })
  await post('staff/walk-in/reissue', { ...replacement, id: visitor.id }, { status: 404 })
  const outsider = await post('join', { queue: 'specialist', key: token() })
  await post('staff/walk-in/reissue', { ...replacement, id: outsider.id }, { status: 404 })

  const attempts = [replacement, { ...replacement, key: token() }]
  const races = await Promise.all(attempts.map((body, server) => request('staff/walk-in/reissue', body, { server })))
  assert.deepEqual(races.map(item => item.status).sort(), [200, 409])
  const accepted = attempts[races.findIndex(item => item.status === 200)]
  const retry = { id: walk.id, number: walk.number, trackingVersion: 1 }
  assert.deepEqual(await post('staff/walk-in/reissue', accepted, { server: 1 }), retry)
  assert.deepEqual(await post('staff/walk-in', { key: original }), retry)
  await post('ticket', { key: original }, { status: 404 })
  await post('ticket/action', { key: original, action: 'leave' }, { status: 404 })
  const updated = await post('ticket', { key: accepted.key })
  assert.deepEqual(updated, before)
  assert.equal((await post('staff/queue')).waiting[1].trackingVersion, 1)
  await post('staff/walk-in/reissue', { ...accepted, trackingVersion: 1 }, { status: 409 })

  await post('staff/call', { head: visitor.id, counter: 'counter-2', requestId: token() })
  await post('staff/call', { head: walk.id, counter: 'counter-1', requestId: token() })
  const move = { id: walk.id, counter: 'counter-1', targetCounter: 'counter-2', requestId: token() }
  const oldCall = await post('ticket', { key: accepted.key })
  await post('staff/transfer', move, { status: 409 })
  await post('staff/transfer', { ...move, targetCounter: 'counter-3' }, { status: 404 })
  await post('staff/visit', { id: visitor.id, counter: 'counter-2', action: 'cancelled' })
  await post('staff/pause', { counter: 'counter-2', paused: true })
  await post('staff/transfer', move, { status: 409 })
  await post('staff/pause', { counter: 'counter-2', paused: false })
  const transfers = [move, { ...move, requestId: token() }]
  const competing = await Promise.all(transfers.map((body, server) => request('staff/transfer', body, { server })))
  assert.deepEqual(competing.map(item => item.status).sort(), [200, 404])
  const transferred = transfers[competing.findIndex(item => item.status === 200)]
  assert.equal((await post('staff/queue')).active, null)
  const newCall = await post('ticket', { key: accepted.key })
  assert.equal(newCall.id, walk.id)
  assert.equal(newCall.counter, 'counter-2')
  assert.equal(newCall.status, 'called')
  assert.notEqual(newCall.arrivalCode, oldCall.arrivalCode)
  await post('staff/check-in', { code: oldCall.arrivalCode, counter: 'counter-1' }, { status: 409 })
  await post('staff/check-in', { code: newCall.arrivalCode, counter: 'counter-2' })

  await restart()
  const retryMove = await post('staff/transfer', transferred)
  assert.deepEqual(retryMove, { id: walk.id, number: walk.number, counter: 'counter-2' })
  assert.equal((await post('ticket', { key: accepted.key })).status, 'arrived')
  const db = new DatabaseSync(app.database, { readOnly: true })
  try {
    assert.deepEqual(db.prepare('SELECT operator FROM visit_transfers').all().map(row => row.operator), ['local-demo'])
    assert.deepEqual(db.prepare('SELECT operator FROM walk_in_tracking_keys').all().map(row => row.operator), ['local-demo'])
  } finally { db.close() }
})

test('company setup keeps new queues and invited staff scoped after restart', async t => {
  const password = token()
  const counter = { id: 'counter-1', label: 'Counter 1' }
  const config = {
    queues: [
      { id: 'main', company: 'demo-company', location: 'demo-location', locationLabel: 'Demo location',
        label: 'Main counter', counters: [counter] },
      { id: 'other', company: 'other-company', location: 'other-location', locationLabel: 'Other location',
        label: 'Other counter', counters: [counter] }
    ],
    staff: [
      { username: 'demo-admin', password, queues: ['main'], adminCompany: 'demo-company' },
      { username: 'other-admin', password, queues: ['other'], adminCompany: 'other-company' }
    ]
  }
  const { app, post, request, restart } = await start(t, { QUEUE_PILOT_CONFIG: JSON.stringify(config) })
  const { token: admin, adminCompany } = await post('staff/login', { username: 'demo-admin', password })
  const { token: otherAdmin } = await post('staff/login', { username: 'other-admin', password })
  assert.equal(adminCompany, 'demo-company')
  await post('staff/company', {}, { status: 403 })
  await post('staff/company', {}, { auth: null, status: 401 })
  assert.deepEqual((await post('staff/company', {}, { auth: admin })).queues.map(queue => queue.id), ['main'])

  const draft = { queue: 'annex', label: 'Annex appointments', location: 'annex', locationLabel: 'Annex office',
    counters: [counter, { id: 'counter-2', label: 'Counter 2' }] }
  const provisioned = await Promise.all([0, 1].map(server => post('staff/company/queue', draft, { auth: admin, server })))
  assert.deepEqual(provisioned[1], provisioned[0])
  assert.equal(provisioned[0].id, 'annex')
  await post('staff/company/queue', { ...draft, label: 'Conflicting edit' }, { auth: admin, status: 409 })
  await post('staff/company/queue', draft, { auth: otherAdmin, status: 409 })
  assert.deepEqual((await post('staff/company', {}, { auth: otherAdmin })).queues.map(queue => queue.id), ['other'])
  assert.equal((await post('staff/queue', { queue: 'annex' }, { auth: admin })).counters.length, 2)

  const invite = { username: 'annex-staff', queues: ['annex'], key: token() }
  await post('staff/company/invite', { ...invite, queues: ['other'] }, { auth: admin, status: 403 })
  await post('staff/company/invite', invite, { auth: otherAdmin, status: 403 })
  const sent = await post('staff/company/invite', invite, { auth: admin })
  assert.ok(sent.expiresAt > Math.floor(Date.now() / 1000))
  assert.equal(Object.hasOwn(sent, 'key'), false)
  assert.deepEqual(await post('staff/company/invite', invite, { auth: admin, server: 1 }), sent)
  await post('staff/company/invite', { ...invite, key: token() }, { auth: admin, status: 409 })

  const passwords = [token(), token()]
  const activation = await Promise.all(passwords.map((secret, server) => request('staff/activate',
    { key: invite.key, password: secret }, { auth: null, server })))
  assert.deepEqual(activation.map(item => item.status).sort(), [200, 410])
  const activatedPassword = passwords[activation.findIndex(item => item.status === 200)]
  assert.deepEqual(await post('staff/activate', { key: invite.key, password: activatedPassword }, { auth: null }),
    { username: invite.username })

  const db = new DatabaseSync(app.database)
  try {
    const row = db.prepare('SELECT verifier,salt FROM managed_staff WHERE username=?').get(invite.username)
    assert.notEqual(row.verifier, activatedPassword)
    assert.equal(row.salt.length, 32)
    assert.equal(db.prepare('SELECT count(*) AS n FROM staff_invitations WHERE keyHash=?').get(invite.key).n, 0)
    const expired = { username: 'expired-staff', queues: ['annex'], key: token() }
    await post('staff/company/invite', expired, { auth: admin })
    db.prepare('UPDATE staff_invitations SET expiresAt=0 WHERE username=?').run(expired.username)
    await post('staff/activate', { key: expired.key, password }, { auth: null, status: 410 })
  } finally { db.close() }

  await restart()
  const signedIn = await post('staff/login', { username: invite.username, password: activatedPassword })
  assert.equal(Object.hasOwn(signedIn, 'adminCompany'), false)
  assert.deepEqual(signedIn.queues.map(queue => queue.id), ['annex'])
  assert.deepEqual((await post('staff/company', {}, { auth: admin })).queues.map(queue => queue.id), ['annex', 'main'])
  await post('staff/company', {}, { auth: signedIn.token, status: 403 })
  await post('staff/queue', { queue: 'main' }, { auth: signedIn.token, status: 403 })
  await post('staff/queue', { queue: 'other' }, { auth: signedIn.token, status: 403 })
  const joined = await post('join', { queue: 'annex', key: token() })
  const called = await post('staff/call', { queue: 'annex', head: joined.id, requestId: token() }, { auth: signedIn.token })
  assert.equal(called.id, joined.id)
})
