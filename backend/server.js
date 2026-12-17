import { createServer } from 'node:http'
import { loadConfig } from './config/environment.js'
import { serveAsset } from './http/assets.js'
import { createRouter, fail } from './http/routes.js'
import { openRepository } from './repositories/tickets.js'
import { createQueue } from './services/queue.js'
import { createStaffAuth } from './services/staff-auth.js'

async function parseBody(req) {
  if (req.method !== 'POST' || req.headers['content-type'] !== 'application/json') {
    fail(400, 'Expected JSON POST.')
  }
  const chunks = []
  let bytes = 0
  for await (const chunk of req) {
    bytes += chunk.length
    if (bytes > 1024) fail(413, 'Request too large.')
    chunks.push(chunk)
  }

  let body
  try {
    body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    fail(400, 'Invalid JSON.')
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) fail(400, 'Invalid request.')
  return body
}

const { host, port, databaseFile, staffKey, returnSeconds, pilot } = loadConfig()
const repository = openRepository(databaseFile)
repository.write(() => repository.provision(pilot.queues))
const staffAuth = createStaffAuth(repository, { staff: pilot.staff, staffKey })
const route = createRouter(createQueue(repository, returnSeconds), staffAuth)

const server = createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; base-uri 'none'")
  res.setHeader('X-Content-Type-Options', 'nosniff')
  const path = req.url.split('?')[0]
  try {
    if (req.method === 'GET') {
      await serveAsset(path, res)
      return
    }
    const body = await parseBody(req)
    const result = route(path, body, req.headers.authorization, req.socket.remoteAddress)
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify(result))
  } catch (err) {
    res.statusCode = err.status || 500
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify({ error: err.status ? err.message : 'Queue unavailable. Try again.' }))
  }
})

server.on('close', () => repository.close())
server.listen(port, host, () => {
  console.log('http://' + host + ':' + server.address().port)
})
