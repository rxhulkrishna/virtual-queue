import { createServer } from 'node:http'
import { loadConfig } from './config/environment.js'
import { serveAsset } from './http/assets.js'
import { createRouter, fail } from './http/routes.js'
import { openRepository } from './repositories/tickets.js'
import { createQueue } from './services/queue.js'
import { createStaffAuth } from './services/staff-auth.js'
import { createCompanySetup } from './services/company.js'
import { deliverCallAlerts } from './services/push.js'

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

const { host, port, databaseFile, staffKey, returnSeconds, pilot, vapid } = loadConfig()
const repository = openRepository(databaseFile)
const staffAuth = createStaffAuth(repository, { staff: pilot.staff, staffKey })
repository.write(() => repository.provision(pilot.queues))
const geofences = new Map(pilot.queues.filter(queue => queue.geofence).map(queue => [queue.id, queue.geofence]))
const companySetup = createCompanySetup(repository, staffAuth)
const route = createRouter(createQueue(repository, returnSeconds, geofences, vapid?.publicKey), staffAuth, companySetup)
let pushTimer
let pushInProgress = false

if (vapid) {
  repository.write(() => repository.purgePushSubscriptions(repository.now()))
  let purgeAt = repository.now() + 3600
  pushTimer = setInterval(async () => {
    if (pushInProgress) return
    pushInProgress = true
    try {
      const now = repository.now()
      if (now >= purgeAt) {
        repository.write(() => repository.purgePushSubscriptions(now))
        purgeAt = now + 3600
      }
      await deliverCallAlerts(repository, vapid)
    } catch {
      // Call alerts are best effort and queue operations remain available.
    } finally {
      pushInProgress = false
    }
  }, 1000).unref()
}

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

server.on('close', () => {
  clearInterval(pushTimer)
  repository.close()
})
server.listen(port, host, () => {
  console.log('http://' + host + ':' + server.address().port)
})
