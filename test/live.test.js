import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { fixture } from './fixture.js'

const token = () => randomBytes(32).toString('hex')
const post = (url, path, body = {}, auth) => fetch(url + '/api/' + path, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', ...(auth && { Authorization: 'Bearer ' + auth }) },
  body: JSON.stringify(body),
  signal: AbortSignal.timeout(10000)
})

async function subscribe(t, url, body, auth) {
  const response = await post(url, 'events', body, auth)
  assert.equal(response.status, 200)
  assert.match(response.headers.get('content-type'), /^text\/event-stream/)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  t.after(() => reader.cancel().catch(() => {}))
  let buffer = ''
  return async event => {
    while (!buffer.includes('\n\n')) {
      const next = await reader.read()
      assert.equal(next.done, false)
      buffer += next.value
    }
    const frame = buffer.slice(0, buffer.indexOf('\n\n'))
    buffer = buffer.slice(frame.length + 2)
    const [type, line] = frame.split('\n')
    assert.equal(type, 'event: ' + event)
    const data = JSON.parse(line.slice(6))
    assert.deepEqual(Object.keys(data), event === 'expired' ? [] : ['version'])
    return data.version
  }
}

test('live feeds respect scope, session logout and shared counter visibility', async t => {
  const password = token()
  const setup = {
    queues: ['main', 'second'].map(id => ({ id, label: id, company: 'demo-company', location: 'demo-location',
      locationLabel: 'Main', counters: [{ id: 'desk', label: 'Desk' }] })),
    staff: [{ username: 'operator', password, queues: ['main'] }]
  }
  const f = await fixture({ QUEUE_PILOT_CONFIG: JSON.stringify(setup) })
  t.after(() => f.close())
  const url = await f.start()
  const staff = { view: 'staff' }
  const login = await (await post(url, 'staff/login', { username: 'operator', password })).json()
  for (const [body, auth, status] of [
    [staff, null, 401], [{ ...staff, queue: 'second' }, login.token, 403],
    [{ view: 'ticket', key: token() }, null, 404], [{ view: 'staff', counter: 'missing' }, login.token, 404],
    [{ view: 'unknown' }, null, 400]
  ]) {
    const response = await post(url, 'events', body, auth)
    assert.equal(response.status, status)
    const error = await response.json()
    assert.equal(typeof error.error, 'string')
    assert.equal(typeof error.code, 'string')
    assert.equal(error.retryable, false)
    assert.ok(error.requestId)
  }

  const read = await subscribe(t, url, staff, login.token)
  const initial = await read('ready')
  const dashboard = () => post(url, 'staff/queue', {}, login.token)
  assert.equal((await dashboard()).headers.get('x-queue-version'), initial)
  const { id } = await (await post(url, 'join', { key: token(), queue: 'second' })).json()
  assert.equal((await dashboard()).headers.get('x-queue-version'), initial)
  const db = new DatabaseSync(f.database)
  try {
    db.prepare("UPDATE tickets SET counterId=(SELECT id FROM counters WHERE slug='desk'),status='called',returnBy=unixepoch()+60 WHERE id=?").run(id)
  } finally { db.close() }
  const changed = await read('change')
  const after = await dashboard()
  assert.equal(after.headers.get('x-queue-version'), changed)
  assert.notEqual(initial, changed)
  assert.deepEqual((await after.json()).counters[0], {
    id: 'desk', label: 'Desk', paused: false, active: null, status: null, busy: true
  })
  await post(url, 'staff/logout', {}, login.token)
  await read('expired')
})

test('snapshots, concurrent live readers, external commits and return deadlines converge', async t => {
  const f = await fixture({ RETURN_WINDOW_SECONDS: '2' })
  t.after(() => f.close())
  const [url, other] = await Promise.all([f.start(), f.start()])
  const before = await post(url, 'display')
  const readers = await Promise.all(Array.from({ length: 12 }, () => subscribe(t, url, { view: 'display' })))
  for (const read of readers) assert.equal(await read('ready'), before.headers.get('x-queue-version'))
  const key = token()
  const { id } = await (await post(other, 'join', { key })).json()
  const after = await post(url, 'display')
  for (const read of readers) assert.equal(await read('change'), after.headers.get('x-queue-version'))
  const read = await subscribe(t, url, { view: 'ticket', key })
  assert.equal(await read('ready'), (await post(url, 'ticket', { key })).headers.get('x-queue-version'))
  assert.equal((await post(url, 'staff/call', { head: id }, f.key)).status, 200)
  const called = await read('change')
  const elapsed = await read('change')
  assert.notEqual(called, elapsed)
  const ticket = await post(url, 'ticket', { key })
  assert.equal(ticket.headers.get('x-queue-version'), elapsed)
  assert.equal((await ticket.json()).returnElapsed, true)
})

test('unchanged waiting rows stay local and only shift changes invalidate totals', async t => {
  const f = await fixture()
  t.after(() => f.close())
  const url = await f.start()
  const dashboard = async waitingVersion => (await post(url, 'staff/queue', { waitingVersion }, f.key)).json()
  const first = await dashboard()
  const key = token()
  await post(url, 'join', { key })
  const joined = await dashboard(first.waitingVersion)
  assert.equal(joined.waiting.length, 1)
  assert.equal(joined.metricsVersion, first.metricsVersion)
  assert.notEqual(joined.waitingVersion, first.waitingVersion)
  await post(url, 'staff/pause', { paused: true }, f.key)
  const paused = await dashboard(joined.waitingVersion)
  assert.ok(paused.paused)
  assert.ok(!('waiting' in paused))
  assert.equal(paused.metricsVersion, first.metricsVersion)
  await post(url, 'staff/pause', { paused: false }, f.key)
  const walk = { key: token() }
  await post(url, 'staff/walk-in', walk, f.key)
  const added = await dashboard(joined.waitingVersion)
  assert.equal(added.waiting.length, 2)
  assert.notEqual(added.metricsVersion, first.metricsVersion)
  await post(url, 'staff/walk-in', walk, f.key)
  const retry = await dashboard(added.waitingVersion)
  assert.ok(!('waiting' in retry))
  assert.equal(retry.metricsVersion, added.metricsVersion)
})

test('a public feed invalidates a temporary join code when the clock passes its deadline', async t => {
  const f = await fixture()
  t.after(() => f.close())
  const url = await f.start()
  const { code } = await (await post(url, 'staff/join-code', {}, f.key)).json()
  const db = new DatabaseSync(f.database)
  try { db.exec("UPDATE queues SET joinCodeExpiresAt=unixepoch()+2 WHERE id='main'") }
  finally { db.close() }
  const display = () => post(url, 'display', { joinCode: code })
  assert.equal((await (await display()).json()).joinCodeValid, true)
  const read = await subscribe(t, url, { view: 'display', joinCode: code })
  const initial = await read('ready')
  const changed = await read('change')
  assert.notEqual(changed, initial)
  const response = await display()
  assert.equal(response.headers.get('x-queue-version'), changed)
  assert.equal((await response.json()).joinCodeValid, false)
})
