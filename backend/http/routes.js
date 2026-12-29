import { bootstrapRequest, platformChange, personalChange, emailAddress, validatePassword } from './platform.js'
import { fail } from './errors.js'
import { settingsChange } from './settings.js'
import { JoinCodeRequired, QueueChanged, TicketExpired, TicketUnavailable } from '../services/queue.js'
import { createQrMatrix } from '../services/qr.js'

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const TICKET_KEY = /^[a-f0-9]{64}$/
const INTAKE_ACTIONS = ['open', 'close', 'end', 'capacity']
const VISITOR_ACTIONS = ['leave', 'defer']
const VISIT_ACTIONS = ['arrive', 'recall', 'completed', 'missed', 'cancelled', ...VISITOR_ACTIONS]

function ticketKey(key) {
  if (typeof key !== 'string' || !TICKET_KEY.test(key)) fail(400, 'Invalid ticket key.')
  return key
}

function slug(value, type, fallback) {
  if (value === undefined) return fallback
  if (typeof value !== 'string' || value.length > 64 || !SLUG.test(value)) fail(400, 'Invalid ' + type + '.')
  return value
}

function id(value) {
  if (!Number.isSafeInteger(value) || value < 1) fail(400, 'Invalid ticket number.')
  return value
}

function revision(value) {
  if (!Number.isSafeInteger(value) || value < 0) fail(400, 'Refresh the dashboard before submitting this change.')
  return value
}

function announcementFlag(value) {
  if (value !== undefined && typeof value !== 'boolean') fail(400, 'Invalid announcement setting.')
  return value === true
}

function intakeChange(body) {
  const { action, capacity, message } = body
  if (!INTAKE_ACTIONS.includes(action)) fail(400, 'Invalid intake action.')
  if (action === 'capacity' && capacity !== null && (!Number.isSafeInteger(capacity) || capacity < 1)) {
    fail(400, 'Enter a positive waiting limit or remove the limit.')
  }
  if (message !== undefined && (!['close', 'end'].includes(action) || typeof message !== 'string' || message.length > 160)) {
    fail(400, 'Enter a reopening message of up to 160 characters when closing or ending service.')
  }
  return { action, capacity, message: message?.trim(), revision: revision(body.revision) }
}

function timestamp(value) {
  if (value !== undefined && (!Number.isSafeInteger(value) || value < 0)) fail(400, 'Invalid shift timestamp.')
  return value
}

function counterSettings(body, counter) {
  const { paused, closed = false, reason = '', durationMinutes = null, confirmLast } = body
  const hasSettings = ['closed', 'reason', 'durationMinutes', 'revision', 'confirmLast'].some(key => key in body)
  if (!hasSettings) return
  if (!counter || typeof closed !== 'boolean' || (closed && paused) ||
      (confirmLast !== undefined && typeof confirmLast !== 'boolean') ||
      typeof reason !== 'string' || reason.length > 160 || (!paused && reason)) {
    fail(400, 'Enter a valid counter state and a pause reason of up to 160 characters.')
  }
  if (durationMinutes !== null && (!paused || !Number.isSafeInteger(durationMinutes) ||
      durationMinutes < 1 || durationMinutes > 1440 || body.revision === undefined)) {
    fail(400, 'Use the current counter revision and a break between 1 and 1440 minutes.')
  }
  return { closed, reason: reason.trim(), durationMinutes, confirmLast,
    revision: body.revision === undefined ? undefined : revision(body.revision) }
}

export function createRouter(queue, staffAuth, settings, platform, bootstrap, insights) {
  function rateLimit(bucket, seconds, maximum) {
    const retryAfter = staffAuth.rateLimitDelay(bucket, seconds, maximum)
    if (retryAfter > 0) fail(429, 'Too many attempts. Wait and try again.', 'RATE_LIMITED', retryAfter)
  }

  return (path, body, auth, address = 'local', { cookieSession = false, expectedUsername } = {}) => {
    try {
      if (path === '/api/qr') return createQrMatrix(body.value)
      if (path === '/api/admin/bootstrap') {
        rateLimit('bootstrap:' + address, 60, 10)
        return bootstrap.activate(bootstrapRequest(body))
      }
      if (path === '/api/forgot') {
        rateLimit('forgot:' + address, 60, 12)
        const email = emailAddress(body.email)
        rateLimit('forgot-address:' + email, 900, 3)
        return staffAuth.forgot(email)
      }
      if (path === '/api/setup') {
        rateLimit('setup:' + address, 60, 30)
        if (typeof body.token !== 'string' || !TICKET_KEY.test(body.token)) fail(400, 'Open the full setup link.')
        validatePassword(body.password)
        const account = staffAuth.setup(body.token, body.password)
        if (!account) fail(410, 'This setup link has expired or was already used. Ask the operator for a new link.')
        return account
      }
      if (path === '/api/staff/login') {
        rateLimit('login:' + address, 60, 30)
        if (typeof body.username !== 'string' || !/^[a-z0-9][a-z0-9._-]{0,63}$/.test(body.username) ||
            typeof body.password !== 'string' || !body.password || body.password.length > 256) {
          fail(400, 'Enter your staff username and password.')
        }
        rateLimit('operator:' + body.username + ':' + address, 300, 10)
        const session = staffAuth.login(body.username, body.password)
        if (!session) fail(401, 'Invalid staff username or password.')
        return { ...session, queues: queue.queueProfiles(session.queues) }
      }

      let principal
      if (path.startsWith('/api/staff/') || path.startsWith('/api/admin/') || (path === '/api/events' && body.view === 'staff')) {
        principal = staffAuth.identify(auth, { allowDemo: !cookieSession })
        if (!principal) {
          if (cookieSession && path === '/api/staff/logout') return { signedOut: true }
          if (auth || path !== '/api/staff/profile') rateLimit('staff-unauthorized:' + address, 60, 60)
          fail(401, 'Staff sign-in is required or your session has expired.')
        }
        if (cookieSession && expectedUsername !== undefined && expectedUsername !== principal.username) {
          fail(401, 'The signed-in staff account changed. Sign in again.')
        }
        if (['/api/admin/insights','/api/staff/help'].includes(path)) {
          return insights(principal, path, body)
        }
        if (path === '/api/staff/account') {
          if (principal.legacy) fail(403, 'Sign in with a named account.')
          if (body.action) rateLimit('change-account:' + principal.username, 300, 12)
          return staffAuth.manage(principal, personalChange(body))
        }
        if (path === '/api/admin/audit') return staffAuth.audit(principal)
        if (path === '/api/admin/platform') {
          if (!['product', 'admin'].includes(principal.role)) fail(403, 'Administrator access is required.')
          return platform(principal, platformChange(body))
        }
        if (path === '/api/admin/settings') {
          if (principal.role !== 'admin' || !principal.companyId) fail(403, 'Company administrator access is required.')
          return settings(principal, settingsChange(body))
        }
        if (path === '/api/staff/logout') {
          staffAuth.logout(principal)
          return { signedOut: true }
        }
        if (path === '/api/staff/profile') {
          const queues = queue.queueProfiles(principal.queues)
          const { username, expiresAt, role, companyId } = principal
          return { username, expiresAt, role, companyId, queues }
        }
      }

      const queueId = slug(body.queue, 'queue', 'main')
      if (principal && !principal.queues.includes(queueId)) fail(403, 'You do not have access to this queue.')
      const counter = slug(body.counter, 'counter')
      switch (path) {
        case '/api/events': {
          if (!['staff', 'display', 'ticket'].includes(body.view)) fail(400, 'Invalid live view.')
          const key = body.view === 'ticket' ? ticketKey(body.key) : undefined
          const scope = queue.subscription(body.view, queueId, counter, key, principal?.queues)
          if (principal?.tokenHash) {
            scope.tokenHash = principal.tokenHash
            scope.expiresAt = principal.expiresAt
          }
          return scope
        }
        case '/api/queue': return queue.summary(queueId)
        case '/api/display': return queue.display(queueId, body.joinCode)
        case '/api/join':
          rateLimit('join:' + address, 60, 90)
          if (body.joinCode !== undefined && (typeof body.joinCode !== 'string' || !/^[a-f0-9]{32}$/.test(body.joinCode))) {
            fail(409, 'This join code is no longer valid. Scan the current join QR or ask staff for help.')
          }
          return queue.join(ticketKey(body.key), queueId, body.joinCode)
        case '/api/ticket': return queue.recover(ticketKey(body.key))
        case '/api/ticket/action':
          if (!VISITOR_ACTIONS.includes(body.action)) fail(400, 'Invalid ticket action.')
          return queue.visitorAction(ticketKey(body.key), body.action)
        case '/api/staff/queue': return queue.dashboard(queueId, counter, body.waitingVersion, principal.queues)
        case '/api/staff/intake': return queue.changeIntake(queueId, intakeChange(body))
        case '/api/staff/walk-in': return queue.walkIn(ticketKey(body.key), queueId)
        case '/api/staff/call':
          return queue.call(id(body.head), queueId, counter,
            body.requestId === undefined ? undefined : ticketKey(body.requestId), announcementFlag(body.announce))
        case '/api/staff/announce':
          if (body.queue === undefined || !counter) fail(400, 'Specify the queue and counter.')
          if (typeof body.requestId !== 'string' || !TICKET_KEY.test(body.requestId)) fail(400, 'Invalid announcement request ID.')
          return queue.announce(id(body.id), queueId, counter, body.requestId)
        case '/api/staff/transfer': {
          const destination = slug(body.destination, 'destination counter')
          if (body.queue === undefined || !counter || !destination) fail(400, 'Specify the queue and both counters.')
          if (typeof body.requestId !== 'string' || !TICKET_KEY.test(body.requestId)) fail(400, 'Invalid transfer request ID.')
          return queue.transfer(id(body.id), queueId, counter, destination, body.requestId, principal.username)
        }
        case '/api/staff/visit':
          if (!VISIT_ACTIONS.includes(body.action)) fail(400, 'Invalid visit action.')
          if (body.announce && body.action !== 'recall') fail(400, 'Only recalls can trigger announcements.')
          return queue.transition(id(body.id), body.action, queueId, counter, announcementFlag(body.announce))
        case '/api/staff/check-in':
          rateLimit('arrival:' + address + ':' + queueId, 60, 90)
          if (typeof body.code !== 'string' || !/^\d{8}$/.test(body.code)) {
            fail(400, 'Enter an 8-digit arrival code.', 'ARRIVAL_FORMAT')
          }
          return queue.checkIn(body.code, queueId, counter)
        case '/api/staff/pause':
          if (typeof body.paused !== 'boolean' ||
              (body.message !== undefined && (typeof body.message !== 'string' || body.message.length > 160))) {
            fail(400, 'Enter a valid pause setting and a message of up to 160 characters.')
          }
          return queue.pause(queueId, counter, body.paused, body.message?.trim() ?? '', counterSettings(body, counter))
        case '/api/staff/join-code': return queue.joinCode(queueId)
        case '/api/staff/metrics': return queue.metrics(queueId, timestamp(body.start), timestamp(body.end))
        default: fail(404, 'Unknown request.')
      }
    } catch (error) {
      if (error instanceof QueueChanged) fail(409, error.message, error.code)
      if (error instanceof JoinCodeRequired) fail(403, error.message)
      if (error instanceof TicketExpired) fail(410, 'This ticket link has expired.')
      if (error instanceof TicketUnavailable) fail(404, error.message || 'Ticket unavailable. Check your private link or ask staff.')
      throw error
    }
  }
}
