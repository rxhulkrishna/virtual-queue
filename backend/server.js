import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { createEvents } from './http/events.js'
import { snapshotVersion } from './services/revisions.js'
import { loadConfig } from './config/environment.js'
import { serveAsset } from './http/assets.js'
import { fail } from './http/errors.js'
import { createRouter } from './http/routes.js'
import { handleStaffSession } from './http/staff-session.js'
import { openRepository } from './repositories/tickets.js'
import { createQueue } from './services/queue.js'
import { createBootstrap } from './services/bootstrap.js'
import { createPlatform } from './services/platform.js'
import { createInsights } from './services/insights.js'
import { createMailer } from './services/mail.js'
import { createSettings } from './services/settings.js'
import { createStaffAuth, importPilot } from './services/staff-auth.js'

async function parseBody(req, path) {
  if (req.method !== 'POST' || req.headers['content-type'] !== 'application/json') {
    fail(400, 'Expected JSON POST.')
  }
  const chunks = []
  let bytes = 0
  for await (const chunk of req) {
    bytes += chunk.length
    if (bytes > (path.startsWith('/api/admin/') ? 32768 :
      ['/api/staff/account','/api/setup','/api/staff/login'].includes(path) ? 4096 : 1024)) fail(413, 'Request too large.')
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

const config = loadConfig()
const { host, port, databaseFile, staffKey, returnSeconds } = config
const repository = openRepository(databaseFile)
repository.write(() => {
  if (!repository.installed() && config.hasPilotConfig) importPilot(repository, config.pilot)
  if (!repository.installed() && !staffKey) {
    if (repository.hasPilotData()) throw Error('Start with the original pilot configuration to preserve your existing queues.')
    repository.provision([])
    repository.markInstalled('operator')
  }
})
const mailer = createMailer(config.mail)
const staffAuth = createStaffAuth(repository, { staffKey, mailer })
const bootstrap = createBootstrap(repository, databaseFile)
const route = createRouter(createQueue(repository, returnSeconds), staffAuth, createSettings(repository),
  createPlatform(repository, mailer), bootstrap, createInsights(repository))

const events = createEvents(repository)
const errorCodes = {
  400: 'INVALID_REQUEST', 401: 'UNAUTHORIZED', 403: 'FORBIDDEN', 404: 'NOT_FOUND',
  409: 'CONFLICT', 410: 'EXPIRED', 413: 'PAYLOAD_TOO_LARGE', 429: 'RATE_LIMITED',
  500: 'INTERNAL_ERROR', 503: 'UNAVAILABLE'
}

export const server = createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; base-uri 'none'")
  res.setHeader('X-Content-Type-Options', 'nosniff')
  const path = req.url.split('?')[0]
  try {
    if (req.method === 'GET') {
      if (path.startsWith('/api/')) fail(404, 'Unknown request.')
      await serveAsset(path, req, res)
      return
    }
    const body = await parseBody(req, path)
    const result = await handleStaffSession({ path, body, request: req, response: res, route, staffAuth })
    if (path === '/api/events') return events.subscribe(res, result)
    if (['/api/staff/logout','/api/setup'].includes(path) || (['/api/admin/platform','/api/staff/account'].includes(path) && body.action) || (path === '/api/staff/login' && body.sessionCookie === true)) events.logout()
    if (result[snapshotVersion]) res.setHeader('X-Queue-Version', result[snapshotVersion])
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify(result))
  } catch (err) {
    if (res.headersSent) return res.destroy()
    // SQLite extended result codes retain the primary code in the low byte.
    const sqliteCode = err.errcode & 0xff
    const storeBusy = sqliteCode === 5 || sqliteCode === 6
    const status = err.status ?? (storeBusy ? 503 : 500)
    const retryAfter = status === 429 ? err.retryAfter : status === 503 ? 1 : undefined
    res.statusCode = status
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Content-Type', 'application/json')
    if (Number.isSafeInteger(retryAfter) && retryAfter > 0) res.setHeader('Retry-After', String(retryAfter))
    res.end(JSON.stringify({
      error: err.status ? err.message : 'Queue unavailable. Try again.',
      code: err.publicCode ?? errorCodes[status] ?? 'INTERNAL_ERROR',
      retryable: status === 429 || status >= 500,
      requestId: randomUUID()
    }))
  }
})

server.on('close', () => {
  events.close()
  repository.close()
})
server.listen(port, host, () => {
  const origin = 'http://' + host + ':' + server.address().port
  bootstrap.prepare(origin)
  console.log(origin)
})
