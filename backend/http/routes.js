import { JoinCodeRequired, QueueChanged, TicketExpired, TicketUnavailable } from '../services/queue.js'
import { LocationRequired } from '../services/geolocation.js'
import { InvalidPushSubscription } from '../services/push.js'
import { createQrMatrix } from '../services/qr.js'
import { CompanyAccessDenied, CompanyConflict, InvitationUnavailable } from '../services/company.js'

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const TICKET_KEY = /^[a-f0-9]{64}$/
const USERNAME = /^[a-z0-9][a-z0-9._-]{0,63}$/
const VISITOR_ACTIONS = ['leave', 'defer']
const VISIT_ACTIONS = ['arrive', 'recall', 'completed', 'missed', 'cancelled', ...VISITOR_ACTIONS]
const INTAKE_ACTIONS = ['open', 'close', 'end', 'capacity']

export function fail(status, message) {
  throw Object.assign(Error(message), { status })
}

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

function timestamp(value) {
  if (value !== undefined && (!Number.isSafeInteger(value) || value < 0)) fail(400, 'Invalid shift timestamp.')
  return value
}

function revision(value) {
  if (!Number.isSafeInteger(value) || value < 0) fail(400, 'Refresh the dashboard before submitting this change.')
  return value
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

function requiredSlug(value, type) {
  if (value === undefined) fail(400, 'Enter a ' + type + '.')
  return slug(value, type)
}

function label(value, type) {
  if (typeof value !== 'string' || !value.trim() || value.length > 80) fail(400, 'Enter a ' + type + ' of up to 80 characters.')
  return value.trim()
}

function companyQueueDraft(body) {
  if (!Array.isArray(body.counters) || !body.counters.length) fail(400, 'Add at least one counter.')
  const counters = body.counters.map(counter => ({ id: requiredSlug(counter?.id, 'counter ID'), label: label(counter?.label, 'counter name') }))
  if (new Set(counters.map(counter => counter.id)).size !== counters.length) fail(400, 'Use each counter ID once.')
  return { queue: requiredSlug(body.queue, 'queue ID'), label: label(body.label, 'queue name'),
    location: requiredSlug(body.location, 'location ID'), locationLabel: label(body.locationLabel, 'location name'), counters }
}

export function createRouter(queue, staffAuth, company) {
  function rateLimit(bucket, seconds, maximum) {
    if (!staffAuth.allowed(bucket, seconds, maximum)) fail(429, 'Too many attempts. Wait a moment and try again.')
  }

  return (path, body, auth, address = 'local') => {
    try {
      if (path === '/api/qr') return createQrMatrix(body.value)
      if (path === '/api/staff/login') {
        rateLimit('login:' + address, 60, 30)
        if (typeof body.username !== 'string' || !USERNAME.test(body.username) ||
            typeof body.password !== 'string' || !body.password || body.password.length > 256) {
          fail(400, 'Enter your staff username and password.')
        }
        rateLimit('operator:' + body.username + ':' + address, 300, 10)
        const session = staffAuth.login(body.username, body.password)
        if (!session) fail(401, 'Invalid staff username or password.')
        return { ...session, queues: queue.queueProfiles(session.queues) }
      }

      if (path === '/api/staff/activate') {
        rateLimit('staff-activate:' + address, 60, 20)
        if (typeof body.password !== 'string' || body.password.length < 16 || body.password.length > 256) {
          fail(400, 'Choose a password of 16 to 256 characters.')
        }
        return company.activate(ticketKey(body.key), body.password)
      }

      let principal
      if (path.startsWith('/api/staff/')) {
        principal = staffAuth.identify(auth)
        if (!principal) {
          rateLimit('staff-unauthorized:' + address, 60, 60)
          fail(401, 'Staff sign-in is required or your session has expired.')
        }
        if (path === '/api/staff/logout') {
          staffAuth.logout(principal)
          return { signedOut: true }
        }
        if (path === '/api/staff/profile') {
          return { queues: queue.queueProfiles(principal.queues), adminCompany: principal.adminCompany }
        }
        if (path === '/api/staff/company' || path.startsWith('/api/staff/company/')) {
          if (!principal.adminCompany) fail(403, 'Company administrator access is required.')
          if (path === '/api/staff/company') return company.overview(principal.adminCompany)
          if (path === '/api/staff/company/queue') return company.createQueue(principal.adminCompany, companyQueueDraft(body))
          if (path === '/api/staff/company/invite') {
            if (typeof body.username !== 'string' || !USERNAME.test(body.username) || !Array.isArray(body.queues) || !body.queues.length) {
              fail(400, 'Enter a staff username and select at least one queue.')
            }
            const queues = [...new Set(body.queues.map(value => requiredSlug(value, 'queue ID')))]
            return company.invite(principal.adminCompany, principal.username, body.username, queues, ticketKey(body.key))
          }
          fail(404, 'Unknown request.')
        }
      }

      const queueId = slug(body.queue, 'queue', 'main')
      if (principal && !principal.queues.includes(queueId)) fail(403, 'You do not have access to this queue.')
      const counter = slug(body.counter, 'counter')
      switch (path) {
        case '/api/queue': return queue.summary(queueId)
        case '/api/display': return queue.display(queueId)
        case '/api/join':
          rateLimit('join:' + address, 60, 90)
          if (body.joinCode !== undefined && (typeof body.joinCode !== 'string' || !/^[a-f0-9]{32}$/.test(body.joinCode))) {
            fail(409, 'This join code is no longer valid. Scan the current join QR or ask staff for help.')
          }
          return queue.join(ticketKey(body.key), queueId, body.joinCode, body.location)
        case '/api/ticket': return queue.recover(ticketKey(body.key))
        case '/api/ticket/push': {
          rateLimit('push:' + address, 60, 60)
          const key = ticketKey(body.key)
          rateLimit('push-ticket:' + key, 60, 8)
          return queue.setPushSubscription(key, body.subscription)
        }
        case '/api/ticket/action':
          if (!VISITOR_ACTIONS.includes(body.action)) fail(400, 'Invalid ticket action.')
          return queue.visitorAction(ticketKey(body.key), body.action)
        case '/api/staff/queue': return queue.dashboard(queueId, counter)
        case '/api/staff/walk-in': return queue.walkIn(ticketKey(body.key), queueId)
        case '/api/staff/walk-in/reissue':
          if (body.verified !== true) fail(400, 'Verify the visitor’s claim under your venue’s policy before replacing the link.')
          return queue.reissueWalkIn(id(body.id), ticketKey(body.key), revision(body.trackingVersion), queueId, principal.username)
        case '/api/staff/intake': return queue.changeIntake(queueId, intakeChange(body))
        case '/api/staff/call':
          return queue.call(id(body.head), queueId, counter,
            body.requestId === undefined ? undefined : ticketKey(body.requestId))
        case '/api/staff/transfer': {
          const target = slug(body.targetCounter, 'target counter')
          if (!counter || !target) fail(400, 'Choose the current counter and a target counter.')
          return queue.transfer(id(body.id), queueId, counter, target, ticketKey(body.requestId), principal.username)
        }
        case '/api/staff/visit':
          if (!VISIT_ACTIONS.includes(body.action)) fail(400, 'Invalid visit action.')
          return queue.transition(id(body.id), body.action, queueId, counter)
        case '/api/staff/check-in':
          rateLimit('arrival:' + address + ':' + queueId, 60, 90)
          if (typeof body.code !== 'string' || !/^\d{8}$/.test(body.code)) fail(400, 'Enter the eight-digit arrival code.')
          return queue.checkIn(body.code, queueId, counter)
        case '/api/staff/pause':
          if (typeof body.paused !== 'boolean' ||
              (body.message !== undefined && (typeof body.message !== 'string' || body.message.length > 160))) {
            fail(400, 'Enter a valid pause setting and a message of up to 160 characters.')
          }
          return queue.pause(queueId, counter, body.paused, body.message?.trim() ?? '')
        case '/api/staff/join-code': return queue.joinCode(queueId)
        case '/api/staff/metrics': return queue.metrics(queueId, timestamp(body.start), timestamp(body.end))
        default: fail(404, 'Unknown request.')
      }
    } catch (error) {
      if (error instanceof QueueChanged) fail(409, error.message)
      if (error instanceof CompanyConflict) fail(409, error.message)
      if (error instanceof CompanyAccessDenied) fail(403, error.message)
      if (error instanceof InvitationUnavailable) fail(410, error.message)
      if (error instanceof JoinCodeRequired || error instanceof LocationRequired) fail(403, error.message)
      if (error instanceof TicketExpired) fail(410, 'This ticket link has expired.')
      if (error instanceof InvalidPushSubscription) fail(400, error.message)
      if (error instanceof TicketUnavailable) fail(404, error.message || 'Ticket unavailable. Check your private link or ask staff.')
      throw error
    }
  }
}
