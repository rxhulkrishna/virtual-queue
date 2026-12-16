import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { openRepository } from './repository.js'
import { createQueue } from './queue.js'
import { createRouter, fail } from './routes.js'

const secret = process.env.STAFF_KEY
if (!secret || secret.length < 16) throw Error('Set STAFF_KEY to at least 16 characters')
const file = process.env.QUEUE_DB || 'data/queue.sqlite'
const route = createRouter(createQueue(openRepository(file)), secret)

const assets = new Map([['/', 'index.html'], ['/staff', 'index.html'], ['/ticket', 'index.html'],
  ['/app.js', 'app.js'], ['/api.js', 'api.js'], ['/ui.js', 'ui.js'],
  ['/staff.js', 'staff.js'], ['/visitor.js', 'visitor.js'], ['/style.css', 'style.css'], ['/ticket.svg', 'ticket.svg']])
const mime = { html:'text/html', js:'text/javascript', css:'text/css', svg:'image/svg+xml' }
const server = createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; base-uri 'none'")
  const path = req.url.split('?')[0]
  if (req.method === 'GET' && assets.has(path)) {
    const name = assets.get(path)
    res.setHeader('Content-Type', mime[name.split('.')[1]] + '; charset=utf-8')
    return res.end(readFileSync(new URL('../frontend/' + name, import.meta.url)))
  }
  res.setHeader('Content-Type', 'application/json')
  try {
    if (req.method !== 'POST' || req.headers['content-type'] !== 'application/json') fail(400, 'Expected JSON POST.')
    let raw = ''
    for await (const chunk of req) {
      raw += chunk
      if (raw.length > 1024) fail(413, 'Request too large.')
    }
    let body
    try { body = JSON.parse(raw) } catch { fail(400, 'Invalid JSON.') }
    if (!body || typeof body !== 'object') fail(400, 'Invalid request.')
    res.end(JSON.stringify(route(path, body, req.headers.authorization)))
  } catch (err) {
    res.statusCode = err.status || 500
    res.end(JSON.stringify({ error: err.status ? err.message : 'Queue unavailable. Try again.' }))
  }
})
server.listen(Number(process.env.PORT ?? 3000), '127.0.0.1', () => {
  console.log('http://127.0.0.1:' + server.address().port)
})
