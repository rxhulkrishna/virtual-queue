import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './fixture.js'

test('page routes serve the browser app and keep server files private', async t => {
  const app = await fixture()
  t.after(() => app.close())
  const url = await app.start()

  for (const path of ['/', '/staff', '/ticket', '/display']) {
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
    '/assets/heart/tickets-0.mp3', '/assets/heart/af_heart.bin', '/assets/heart/test.wav',
    '/frontend/assets/heart/letters.wav', '/assets/voice-en.wav', '/src/components/heartClips.js',
    '/assets/voice-test.wav', '/frontend/assets/voice-en.wav', '/frontend/src/components/offlineVoice.js',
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
