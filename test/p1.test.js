import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { backup, DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import jsQR from 'jsqr'
import { fixture } from './fixture.js'
import { openRepository } from '../backend/repositories/tickets.js'
import { createQueue } from '../backend/services/queue.js'
import { loadConfig } from '../backend/config/environment.js'

const token = () => randomBytes(32).toString('hex')
const counters = [{ id: 'counter-1', label: 'Counter 1' }, { id: 'counter-2', label: 'Counter 2' }]
const alphaPassword = token()
const betaPassword = token()
const setup = {
  queues: [
    { id: 'main', company: 'demo-company', location: 'demo-location', locationLabel: 'Central office',
      label: 'General service', joinCodeRequired: true, counters },
    { id: 'annex', company: 'demo-company', location: 'annex', locationLabel: 'Annex office',
      label: 'Annex service', counters },
    { id: 'other', company: 'beta', location: 'central', locationLabel: 'Other office',
      label: 'Other service', counters }
  ],
  staff: [
    { username: 'alpha-staff', password: alphaPassword, queues: ['main'] },
    { username: 'beta-staff', password: betaPassword, queues: ['other'] }
  ]
}

test('ticket prefixes default to A and accept only one uppercase English letter', () => {
  const config = ticketPrefix => loadConfig({
    QUEUE_PILOT_CONFIG: JSON.stringify({ ...setup, queues: [{ ...setup.queues[0], ticketPrefix }, ...setup.queues.slice(1)] })
  }).pilot.queues[0]
  assert.equal(config().ticketPrefix, 'A')
  for (const letter of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') assert.equal(config(letter).ticketPrefix, letter)
  for (const value of [null, '', 'a', 'AA', '1', ' A', 'Ä', 1, ['A']]) {
    assert.throws(() => config(value), /ticketPrefix/)
  }
})

test('queue prefixes follow private recovery and staff operations without changing ticket order', async t => {
  const main = { ...setup.queues[0], ticketPrefix: 'Z', joinCodeRequired: false }
  const config = { ...setup, queues: [main, ...setup.queues.slice(1)] }
  const app = await fixture({ QUEUE_PILOT_CONFIG: JSON.stringify(config) })
  t.after(() => app.close())
  const url = await app.start()
  async function post(path, body = {}) {
    const response = await fetch(url + '/api/' + path, {
      method: 'POST', body: JSON.stringify(body),
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + app.key }
    })
    assert.equal(response.status, 200, path)
    return response.json()
  }
  const key = token()
  const first = await post('join', { key })
  const second = await post('staff/walk-in', { key: token() })
  const other = await post('join', { key: token(), queue: 'other' })
  assert.equal(first.ticketPrefix, 'Z')
  assert.equal(second.ticketPrefix, 'Z')
  assert.equal(other.ticketPrefix, 'A')
  assert.equal(other.number, first.number)
  assert.equal((await post('ticket', { key, queue: 'other' })).ticketPrefix, 'Z')
  const desk = await post('staff/queue')
  assert.equal(desk.ticketPrefix, 'Z')
  assert.equal(desk.queues[0].ticketPrefix, 'Z')
  assert.deepEqual(desk.waiting.map(row => row.id), [first.id, second.id])
  const counter = 'counter-1'
  assert.equal((await post('staff/call', { head: first.id, counter, announce: true })).ticketPrefix, 'Z')
  const board = await post('display')
  assert.equal(board.ticketPrefix, 'Z')
  assert.equal(board.calls[0].id, first.number)
  assert.equal(board.announcements[0].number, first.number)
  assert.equal((await post('queue')).ticketPrefix, 'Z')
  const { arrivalCode } = await post('ticket', { key })
  assert.equal((await post('staff/check-in', { counter, code: arrivalCode })).ticketPrefix, 'Z')
})

test('scoped pilot supports two counters, QR arrival, pause, fair waiting and shift totals', async t => {
  const f = await fixture({ STAFF_KEY: '', QUEUE_PILOT_CONFIG: JSON.stringify(setup) })
  t.after(() => f.close())
  let urls = await Promise.all([f.start(), f.start()])
  async function post(path, body = {}, { auth, server = 0, status = 200 } = {}) {
    const response = await fetch(urls[server] + '/api/' + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(auth && { Authorization: 'Bearer ' + auth }) },
      body: JSON.stringify(body)
    })
    const data = await response.json()
    assert.equal(response.status, status, path + ' ' + JSON.stringify(data))
    return data
  }
  const login = (username, password) => post('staff/login', { username, password })
  const { token: alpha, queues } = await login('alpha-staff', alphaPassword)
  const { token: beta } = await login('beta-staff', betaPassword)
  assert.deepEqual(queues.map(queue => queue.id), ['main'])

  for (const queue of ['annex', 'other']) {
    await post('staff/queue', { queue }, { auth: alpha, status: 403 })
    await post('staff/metrics', { queue }, { auth: alpha, status: 403 })
  }
  await post('staff/queue', { queue: 'main' }, { auth: beta, status: 403 })
  const staff = (route, payload = {}, options = {}) =>
    post('staff/' + route, { queue: 'main', ...payload }, { auth: alpha, ...options })
  const joinCode = (await staff('join-code')).code

  const first = { key: token(), queue: 'main', joinCode }
  const walkIn = { key: token(), queue: 'main' }
  const third = { key: token(), queue: 'main', joinCode }
  await post('join', { key: first.key, queue: 'main' }, { status: 403 })
  const a = await post('join', first)
  const b = await staff('walk-in', walkIn)
  const c = await post('join', third)
  const waiting = (await staff('queue')).waiting
  assert.ok(waiting.every(row => Number.isInteger(row.joinedAt) && row.joinedAt > 0 && row.canDefer))
  assert.ok(!('joinedAt' in a))
  const otherTicket = await post('join', { queue: 'other', key: token() })
  assert.notEqual(otherTicket.id, a.id)
  assert.equal(otherTicket.number, a.number)
  await staff('visit', { id: otherTicket.id, action: 'cancelled', counter: 'counter-1' }, { status: 404 })
  await post('staff/call', { queue: 'other', head: otherTicket.id, counter: 'counter-1', requestId: token() }, { auth: beta })
  const otherDisplay = await post('display', { queue: 'other' })
  assert.deepEqual(otherDisplay.calls, [{ id: 1, counter: 'counter-1', label: 'Counter 1' }])
  assert.equal((await post('ticket', { key: walkIn.key })).id, b.id)
  assert.equal((await post('ticket', { key: walkIn.key }, { server: 1 })).id, b.id)

  await post('ticket/action', { key: first.key, action: 'defer' })
  await post('ticket/action', { key: first.key, action: 'defer' })
  const reordered = (await staff('queue')).waiting
  assert.deepEqual(reordered.map(ticket => ticket.id), [b.id, c.id, a.id])
  assert.deepEqual(reordered[2], { ...waiting[0], canDefer: false })

  await staff('pause', { paused: true, message: 'Short break' })
  const display = await post('display', { queue: 'main' })
  assert.equal(display.paused, true)
  assert.equal(display.message, 'Short break')
  await staff('call', { head: b.id, counter: 'counter-1', requestId: token() }, { status: 409 })
  await staff('pause', { paused: false })
  await staff('pause', { counter: 'counter-2', paused: true })
  await staff('call', { head: b.id, counter: 'counter-2', requestId: token() }, { status: 409 })
  await staff('pause', { counter: 'counter-2', paused: false })

  const calls = counters.map(counter => ({ head: b.id, counter: counter.id, requestId: token() }))
  const results = await Promise.all(calls.map((call, server) => staff('call', call, {server})))
  assert.deepEqual(results.map(result => result.id).sort((left, right) => left - right), [b.id, c.id])
  for (const [index, call] of calls.entries()) {
    assert.equal((await staff('call', call, { server: 1 - index })).id, results[index].id)
  }

  const bTicket = await post('ticket', { key: walkIn.key })
  assert.equal(bTicket.status, 'called')
  assert.ok(bTicket.counterLabel)
  assert.ok(bTicket.arrivalCode)
  const matching = bTicket.counter
  const wrong = counters.find(counter => counter.id !== matching).id
  await staff('check-in', { code: bTicket.arrivalCode, counter: wrong }, { status: 409 })
  await staff('check-in', { code: bTicket.arrivalCode, counter: matching })
  await staff('check-in', { code: bTicket.arrivalCode, counter: matching }, { server: 1 })
  assert.equal((await post('ticket', { key: walkIn.key })).status, 'arrived')
  await staff('visit', { id: b.id, action: 'completed', counter: matching })
  await staff('visit', { id: b.id, action: 'completed', counter: matching })

  await post('ticket/action', { key: first.key, action: 'leave' })
  assert.equal((await post('ticket', { key: first.key })).status, 'left')
  const newDisplay = await post('display', { queue: 'main' })
  assert.equal(newDisplay.calls.length, 1)
  assert.deepEqual(Object.keys(newDisplay.calls[0]).sort(), ['counter','id','label'])
  assert.deepEqual((await post('display', { queue: 'other' })).calls, otherDisplay.calls)
  const end = Math.floor(Date.now() / 1000) + 1
  const window = { start: end - 8 * 3600, end }
  const metrics = await staff('metrics', window)
  assert.equal(metrics.completed, 1)
  assert.deepEqual(metrics.completedByHour, [0, 0, 0, 0, 0, 0, 0, 1])
  assert.equal(metrics.walkIns, 1)
  assert.ok(metrics.interventions > 0)
  const otherMetrics = await post('staff/metrics', { ...window, queue: 'other' }, { auth: beta })
  assert.equal(otherMetrics.walkIns, 0)
  assert.deepEqual(otherMetrics.completedByHour, Array(8).fill(0))

  const cTicket = await post('ticket', { key: third.key })
  const clock = new DatabaseSync(f.database)
  try {
    clock.prepare('UPDATE arrival_codes SET expiresAt=unixepoch()-1 WHERE ticketId=?').run(c.id)
    clock.prepare('UPDATE queues SET joinCodeExpiresAt=unixepoch()-1 WHERE id=?').run('main')
  } finally { clock.close() }
  await staff('check-in', { code: cTicket.arrivalCode, counter: cTicket.counter }, { status: 409 })
  await post('join', { key: token(), queue: 'main', joinCode }, { status: 409 })

  await post('staff/logout', {}, { auth: alpha })
  await staff('queue', {}, { status: 401 })
  for (let attempt = 0; attempt < 10; attempt++) {
    await post('staff/login', { username: 'unknown', password: token() }, {
      server: attempt % 2, status: 401
    })
  }
  await post('staff/login', { username: 'unknown', password: token() }, { server: 1, status: 429 })
  await f.stop()
  urls = [await f.start()]
  assert.equal((await post('ticket', { key: walkIn.key })).status, 'completed')
  assert.equal((await post('display', { queue: 'main' })).calls.length, 1)
  const source = new DatabaseSync(f.database, { readOnly: true })
  const restoredPath = f.database + '.backup'
  try { await backup(source, restoredPath) }
  finally { source.close() }
  const restored = await fixture({
    STAFF_KEY: '', QUEUE_DB: restoredPath, QUEUE_PILOT_CONFIG: JSON.stringify(setup)
  })
  try {
    urls = [await restored.start()]
    assert.equal((await post('ticket', { key: walkIn.key })).status, 'completed')
    assert.equal((await post('display', { queue: 'main' })).calls.length, 1)
  } finally { await restored.close() }
})

test('counter status is scoped to its queue and the dashboard clock matches the return window', async t => {
  const shared = { ...setup.queues[0], id: 'appointments', label: 'Appointments' }
  const queues = [...setup.queues, shared]
  const credentials = { username: 'operator', password: token() }
  const config = { queues, staff: [{ ...credentials, queues: queues.map(queue => queue.id) }] }
  const f = await fixture({ STAFF_KEY: '', QUEUE_PILOT_CONFIG: JSON.stringify(config) })
  t.after(() => f.close())
  const url = await f.start()
  let session
  async function post(route, queue = 'main', fields = {}) {
    const response = await fetch(url + '/api/staff/' + route, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(session && { Authorization: 'Bearer ' + session }) },
      body: JSON.stringify({ queue, ...fields })
    })
    assert.equal(response.status, 200, route)
    return response.json()
  }
  session = (await post('login', 'main', credentials)).token
  const idle = { ...counters[0], paused: false, active: null, status: null, busy: false }
  const before = Math.floor(Date.now() / 1000)
  const dashboard = await post('queue')
  assert.ok(Number.isInteger(dashboard.serverTime))
  assert.ok(dashboard.serverTime >= before && dashboard.serverTime <= Math.floor(Date.now() / 1000))
  assert.deepEqual(dashboard.counters[0], idle)

  const ticket = await post('walk-in', 'main', { key: token() })
  await post('call', 'main', { head: ticket.id, requestId: token() })
  const called = await post('queue')
  assert.equal(called.active.canMarkMissed, called.serverTime >= called.active.returnBy)
  for (const status of ['called', 'arrived']) {
    if (status === 'arrived') await post('visit', 'main', { id: ticket.id, action: 'arrive' })
    const second = await post('queue', 'main', { counter: 'counter-2' })
    assert.deepEqual(second.counters[0], { ...idle, active: ticket.number, status, busy: true })
    const sibling = await post('queue', 'appointments')
    assert.equal(sibling.active, null)
    assert.deepEqual(sibling.counters[0], { ...idle, busy: true })
    for (const queue of ['annex', 'other']) assert.deepEqual((await post('queue', queue)).counters[0], idle)
  }
  await post('visit', 'main', { id: ticket.id, action: 'completed' })
  assert.deepEqual((await post('queue')).counters[0], idle)
})

test('real QR matrix decodes without exposing it through a GET URL', async t => {
  const f = await fixture()
  t.after(() => f.close())
  const url = await f.start()
  const value = url + '/ticket#' + token()
  const response = await fetch(url + '/api/qr', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ value })
  })
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  const {size, modules} = await response.json()
  const scale = 4
  const width = (size + 8) * scale
  const rgba = new Uint8ClampedArray(width * width * 4).fill(255)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (modules[y * size + x] !== '1') continue
      for (let dy = 0; dy < scale; dy++) {
        for (let dx = 0; dx < scale; dx++) {
          const start = (((y + 4) * scale + dy) * width + (x + 4) * scale + dx) * 4
          rgba.fill(0, start, start + 3)
        }
      }
    }
  }
  assert.equal(jsQR(rgba, width, width)?.data, value)
  assert.equal((await fetch(url + '/api/qr')).status, 404)
})

test('arrival errors distinguish queue-local mistakes and expiry without revealing other queues', async t => {
  const shared = { ...setup.queues[0], id: 'appointments', label: 'Appointments', joinCodeRequired: false }
  const app = await fixture({ QUEUE_PILOT_CONFIG: JSON.stringify({
    queues: [{ ...setup.queues[0], joinCodeRequired: false }, shared], staff: []
  }) })
  t.after(() => app.close())
  const servers = await Promise.all([app.start(), app.start()])
  async function post(route, body, expected = 200, server = 0) {
    const response = await fetch(servers[server] + '/api/' + route, {
      method: 'POST', headers: { 'Content-Type':'application/json', Authorization:'Bearer ' + app.key },
      body: JSON.stringify(body)
    })
    assert.equal(response.status, expected, route)
    return response.json()
  }
  const counter = 'counter-1'
  async function reject(code, type, target = counter) {
    const error = await post('staff/check-in', { code, counter: target }, type === 'ARRIVAL_FORMAT' ? 400 : 409)
    assert.equal(error.code, type)
    assert.equal(error.retryable, false)
    return error.error
  }
  const key = token()
  const {id} = await post('join', {key})
  await post('staff/call', { head:id, counter })
  const current = await post('ticket', {key})
  const code = current.arrivalCode
  const invalid = String((Number(code) + 1) % 100000000).padStart(8, '0')
  assert.match(await reject('123', 'ARRIVAL_FORMAT'), /8-digit/)
  const message = await reject(invalid, 'ARRIVAL_INVALID')
  assert.match(message, /Invalid arrival code/)
  assert.match(await reject(code, 'ARRIVAL_COUNTER', 'counter-2'), /this counter/)
  assert.equal((await post('ticket', {key})).status, 'called')

  function expire() {
    const db = new DatabaseSync(app.database)
    try {
      db.exec('PRAGMA busy_timeout=5000')
      db.prepare('UPDATE arrival_codes SET expiresAt=unixepoch()-1 WHERE ticketId=?').run(id)
    } finally { db.close() }
  }
  expire()
  const another = await post('join', {key:token()})
  await post('staff/call', { head:another.id, counter:'counter-2' })
  assert.match(await reject(code, 'ARRIVAL_EXPIRED'), /Recall the ticket/)
  await post('staff/visit', {id, counter, action:'recall'})
  const fresh = (await post('ticket', {key})).arrivalCode
  assert.equal(await reject(code, 'ARRIVAL_INVALID'), message)
  expire()
  assert.match(await reject(fresh, 'ARRIVAL_EXPIRED'), /manually/)
  await post('staff/visit', {id, counter, action:'cancelled'})
  const otherKey = token()
  const ticket = await post('join', {key:otherKey, queue:shared.id})
  const repo = openRepository(app.database)
  try {
    createQueue(repo).call(ticket.id, shared.id, counter)
  } finally { repo.close() }
  const otherCode = (await post('ticket', {key:otherKey})).arrivalCode
  assert.equal(await reject(otherCode, 'ARRIVAL_INVALID'), message)
  assert.equal((await post('ticket', {key:otherKey})).status, 'called')
})
