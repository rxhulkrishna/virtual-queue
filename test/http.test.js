import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { fixture } from './fixture.js'
import { openRepository } from '../backend/repositories/tickets.js'

test('page routes serve the browser app and keep server files private', async t => {
  const app = await fixture()
  t.after(() => app.close())
  const url = await app.start()

  for (const path of ['/', '/staff', '/ticket', '/display', '/setup', '/settings', '/admin']) {
    const response = await fetch(url + path)
    assert.equal(response.status, 200, path)
    assert.match(response.headers.get('content-type'), /^text\/html/)
    assert.equal(response.headers.get('referrer-policy'), 'no-referrer')
    assert.equal(response.headers.get('cache-control'), 'no-store')
  }

  for (const [path, type] of [
    ['/assets/waves.svg', 'image/svg+xml'],
    ...['letters', 'digits', 'counters', 'phrases'].map(name => ['/assets/heart/' + name + '.wav', 'audio/wav']),
    ['/src/components/offlineVoice.js', 'text/javascript'],
    ['/src/components/choices.js', 'text/javascript'],
    ['/src/shared/dialogs.js', 'text/javascript'],
    ['/src/components/icons.js', 'text/javascript'],
    ['/src/components/shift.js', 'text/javascript'],
    ...['regular', 'medium', 'semibold', 'bold'].map(weight => ['/assets/fonts/inter-' + weight + '.otf', 'font/otf'])
  ]) {
    const response = await fetch(url + path)
    assert.equal(response.status, 200, path)
    assert.equal(response.headers.get('content-type').split(';')[0], type, path)
    const bytes = Buffer.from(await response.arrayBuffer())
    assert.ok(bytes.length > 0)
    if (type === 'audio/wav') {
      assert.equal(bytes.toString('ascii', 0, 4), 'RIFF')
      assert.equal(bytes.toString('ascii', 8, 12), 'WAVE')
    }
  }

  for (const path of [
    '/assets/ticket.svg', '/assets/fonts/atkinson-hyperlegible-next-latin.woff2', '/assets/fonts/ibm-plex-mono-medium-latin.woff2',
    '/assets/heart/tickets-0.mp3', '/assets/heart/af_heart.bin', '/assets/heart/test.wav',
    '/frontend/assets/heart/letters.wav', '/assets/voice-en.wav', '/src/components/heartClips.js',
    '/assets/voice-test.wav', '/frontend/assets/voice-en.wav', '/frontend/src/components/offlineVoice.js',
    '/backend/operator.js', '/backend/repositories/accounts.js', '/data/pilot-local.json', '/data/queue.sqlite.admin-setup.txt',
    '/backend/server.js', '/backend/config/environment.js', '/backend/database/migrations/001-tickets.sql',
    '/backend/database/migrations/004-ticket-join-time.sql', '/virtual-queue-preview.html',
    '/node_modules/jsqr/dist/jsQR.js', '/data/queue.sqlite', '/data/.local-staff-key', '/.env', '/package.json', '/test/fixture.js'
  ]) {
    const response = await fetch(url + path)
    assert.equal(response.status, 404, path)
  }
})

test('the HTTP boundary rejects invalid JSON objects and oversized UTF-8 payloads', async t => {
  const app = await fixture()
  t.after(() => app.close())
  const url = await app.start()
  const request = body => fetch(url + '/api/queue', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body
  })
  for (const body of ['{', 'null', '[]', '"text"']) {
    assert.equal((await request(body)).status, 400)
  }
  const multibyte = JSON.stringify({ value: '界'.repeat(400) })
  assert.equal((await request(multibyte)).status, 413)
  assert.equal((await request('{}')).status, 200)
})

test('registered static files revalidate while HTML and private responses stay uncached', async t => {
  const f = await fixture()
  t.after(() => f.close())
  const url = await f.start()
  for (const path of [
    '/src/api/live.js', '/styles/main.css', '/vendor/jsqr.js', '/assets/heart/letters.wav', '/src/components/offlineVoice.js'
  ]) {
    const asset = await fetch(url + path)
    assert.equal(asset.status, 200)
    assert.equal(asset.headers.get('cache-control'), 'public, no-cache')
    const tag = asset.headers.get('etag')
    assert.ok(tag)
    const cached = await fetch(url + path, { headers: { 'If-None-Match': tag } })
    assert.equal(cached.status, 304)
    assert.equal(await cached.text(), '')
  }
  const missing = await fetch(url + '/bad-path', { headers: { Accept: 'text/html' } })
  assert.equal(missing.status, 404)
  assert.equal(missing.headers.get('cache-control'), 'no-store')
  assert.match(await missing.text(), /Page not found/i)
  const api = await fetch(url + '/api/missing')
  assert.equal(api.status, 404)
  assert.equal((await api.json()).code, 'NOT_FOUND')
})

test('rate-limit delay follows the same window even when blocked requests repeat', async t => {
  const app = await fixture()
  t.after(() => app.close())
  const repo = openRepository(app.database)
  try {
    const attempt = now => repo.write(() => repo.useRateLimit('fixture', now, 60, 2))
    assert.equal(attempt(100), 0)
    assert.equal(attempt(101), 0)
    assert.equal(attempt(120), 40)
    assert.equal(attempt(159), 1)
    assert.equal(attempt(160), 0)
  } finally {
    repo.close()
  }
})

test('rate limits advertise the remaining window without exposing bucket details', async t => {
  const app = await fixture()
  t.after(() => app.close())
  const url = await app.start()
  const headers = { 'Content-Type': 'application/json' }
  const attempt = () => fetch(url + '/api/staff/login', { method: 'POST', headers, body: '{}' })
  const initial = await attempt()
  assert.equal(initial.status, 400)
  assert.equal(initial.headers.get('Retry-After'), null)

  const db = new DatabaseSync(app.database)
  try {
    db.exec('UPDATE rate_windows SET hits=30, startAt=unixepoch()-45')
    const limited = await attempt()
    assert.equal(limited.status, 429)
    assert.equal(limited.headers.get('Cache-Control'), 'no-store')
    assert.match(limited.headers.get('Retry-After'), /^\d+$/)
    const delay = Number(limited.headers.get('Retry-After'))
    assert.ok(delay > 0 && delay <= 15)
    const { code, retryable, requestId } = await limited.json()
    assert.equal(code, 'RATE_LIMITED')
    assert.equal(retryable, true)
    assert.ok(requestId)
    db.exec('UPDATE rate_windows SET startAt=unixepoch()-60')
    assert.equal((await attempt()).status, 400)
  } finally {
    db.close()
  }
})

test('database contention gives clients a short retry hint without leaking implementation details', async t => {
  const app = await fixture()
  t.after(() => app.close())
  const url = await app.start()
  const db = new DatabaseSync(app.database)
  try {
    db.exec('BEGIN IMMEDIATE')
    const response = await fetch(url + '/api/staff/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
      signal: AbortSignal.timeout(10000)
    })
    assert.equal(response.status, 503)
    assert.equal(response.headers.get('Retry-After'), '1')
    assert.equal(response.headers.get('Cache-Control'), 'no-store')
    const { error, code, retryable, requestId } = await response.json()
    assert.equal(error, 'Queue unavailable. Try again.')
    assert.equal(code, 'UNAVAILABLE')
    assert.equal(retryable, true)
    assert.ok(requestId)
  } finally {
    db.close()
  }
})
