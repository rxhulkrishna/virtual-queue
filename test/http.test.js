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
    ['/src/components/choices.js', 'text/javascript'],
    ['/src/shared/dialogs.js', 'text/javascript'],
    ['/src/components/icons.js', 'text/javascript'],
    ['/src/components/shift.js', 'text/javascript'],
    ...['regular', 'medium', 'semibold', 'bold'].map(weight => ['/assets/fonts/inter-' + weight + '.otf', 'font/otf'])
  ]) {
    const response = await fetch(url + path)
    assert.equal(response.status, 200, path)
    assert.equal(response.headers.get('content-type').split(';')[0], type, path)
    assert.ok((await response.arrayBuffer()).byteLength > 0)
  }

  for (const path of [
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
