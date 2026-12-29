import assert from 'node:assert/strict'
import { request } from 'node:http'
import { randomBytes } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { fixture } from './fixture.js'

const password = randomBytes(24).toString('hex')
const login = { username: 'operator', password, sessionCookie: true }

async function start(t) {
  const app = await fixture({ QUEUE_PILOT_CONFIG: JSON.stringify({
    queues: ['main', 'second'].map(id => ({ id, label: id, company: 'demo-company', location: 'demo-location',
      locationLabel: 'Main', counters: [{ id: 'desk', label: 'Desk' }] })),
    staff: [{ username: login.username, password, queues: ['main'] }]
  }) })
  t.after(() => app.close())
  const url = await app.start()
  const post = (path, body = {}, headers = {}) => {
    const target = url + '/api/' + path
    const payload = JSON.stringify(body)
    if (headers.Host) { // Exercise proxy Host preservation using a raw HTTP request.
      return new Promise((resolve, reject) => {
        const req = request(target, {
          method: 'POST',
          signal: AbortSignal.timeout(5000),
          headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload), ...headers }
        }, res => {
          res.resume()
          resolve({ status: res.statusCode, headers: new Headers(res.headers) })
        })
        req.on('error', reject)
        req.end(payload)
      })
    }
    return fetch(target, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      signal: AbortSignal.timeout(5000),
      body: payload
    })
  }
  return { app, url, post }
}

function extractCookie(response) {
  const header = response.headers.get('set-cookie')
  assert.match(header, /^vq_staff=[a-f0-9]{64}; Path=\/api; HttpOnly; SameSite=Strict; Max-Age=\d+/)
  return { header, cookie: header.split(';')[0] }
}

test('staff browser login keeps a server-bound cookie and applies scope to staff requests and streams', async t => {
  const { post, url } = await start(t)
  const origin = { Origin: url, 'Sec-Fetch-Site': 'same-origin' }
  const response = await post('staff/login', login, origin)
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  const { header, cookie } = extractCookie(response)
  assert.doesNotMatch(header, /Secure/)
  const details = await response.json()
  assert.equal(details.username, 'operator')
  assert.ok(details.expiresAt > Date.now() / 1000)
  assert.deepEqual(Object.keys(details).sort(), ['companyId', 'expiresAt', 'queues', 'role', 'username'])
  assert.deepEqual(details.queues.map(queue => queue.id), ['main'])
  const browser = { ...origin, Cookie: cookie }
  const profile = await post('staff/profile', {}, browser)
  assert.equal(profile.status, 200)
  assert.deepEqual(await profile.json(), details)
  assert.equal((await post('staff/queue', {}, browser)).status, 200)
  assert.equal((await post('staff/queue', { queue: 'second' }, browser)).status, 403)
  const stale = { ...browser, 'X-Staff-Username': 'other-operator' }
  assert.equal((await post('staff/pause', { paused: true }, stale)).status, 401)
  assert.equal((await post('events', { view: 'staff' }, stale)).status, 401)
  assert.equal((await post('staff/logout', {}, stale)).status, 401)
  assert.equal((await (await post('staff/queue', {}, browser)).json()).paused, false)
  assert.equal((await post('display', { queue: 'second' }, { Cookie: cookie })).status, 200)

  const stream = await post('events', { view: 'staff' }, browser)
  assert.match(stream.headers.get('content-type'), /^text\/event-stream/)
  const reader = stream.body.pipeThrough(new TextDecoderStream()).getReader()
  t.after(() => reader.cancel().catch(() => {}))
  assert.match((await reader.read()).value, /event: ready/)
  const logout = await post('staff/logout', {}, browser)
  assert.equal(logout.status, 200)
  assert.equal(logout.headers.get('set-cookie'), 'vq_staff=; Path=/api; HttpOnly; SameSite=Strict; Max-Age=0')
  assert.match((await reader.read()).value, /event: expired/)
  assert.equal((await post('staff/profile', {}, browser)).status, 401)
  assert.equal((await post('staff/logout', {}, browser)).status, 200)
  assert.equal((await post('staff/logout', {}, origin)).status, 200)
})

test('cookie session requests enforce same-origin use and require HTTPS outside loopback', async t => {
  const { post, url } = await start(t)
  for (const headers of [
    {},
    { Origin: 'null' },
    { Origin: 'https://other.example' },
    { Origin: url, 'Sec-Fetch-Site': 'same-site' },
    { Origin: 'http://queue.example', Host: 'queue.example', 'X-Forwarded-Proto': 'https' }
  ]) {
    const response = await post('staff/login', login, headers)
    assert.equal(response.status, 403)
    assert.equal(response.headers.has('set-cookie'), false)
  }

  const origin = { Origin: 'https://queue.example', Host: 'queue.example' }
  const response = await post('staff/login', login, origin)
  assert.equal(response.status, 200)
  const { header, cookie } = extractCookie(response)
  assert.match(header, /; Secure$/)
  for (const otherOrigin of [{}, { Origin: 'https://else.example' }, { Origin: 'http://queue.example' }]) {
    const headers = { Host: origin.Host, Cookie: cookie, ...otherOrigin }
    assert.equal((await post('staff/profile', {}, headers)).status, 403)
    assert.equal((await post('staff/logout', {}, headers)).status, 403)
  }
  assert.equal((await post('staff/profile', {}, { ...origin, Cookie: cookie })).status, 200)
})

test('staff session login rotation, server expiry and anonymous profile checks', async t => {
  const { app, post, url } = await start(t)
  const origin = { Origin: url }
  const old = extractCookie(await post('staff/login', login, origin)).cookie
  const current = extractCookie(await post('staff/login', login, { ...origin, Cookie: old })).cookie
  assert.notEqual(old, current)
  assert.equal((await post('staff/profile', {}, { ...origin, Cookie: old })).status, 401)
  assert.equal((await post('staff/profile', {}, { ...origin, Cookie: current })).status, 200)

  const db = new DatabaseSync(app.database)
  try {
    db.exec('UPDATE staff_sessions SET expiresAt=unixepoch()')
    const buckets = db.prepare('SELECT count(*) AS n FROM rate_windows').get().n
    assert.equal((await post('staff/profile', {}, origin)).status, 401)
    assert.equal(db.prepare('SELECT count(*) AS n FROM rate_windows').get().n, buckets)
  } finally {
    db.close()
  }
  assert.equal((await post('staff/profile', {}, { ...origin, Cookie: current })).status, 401)
  assert.equal((await post('staff/logout', {}, { ...origin, Cookie: current })).status, 200)
})
