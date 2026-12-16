import { createHash, timingSafeEqual } from 'node:crypto'
import { QueueChanged, TicketUnavailable } from '../services/queue.js'

const digest = value => createHash('sha256').update(value).digest()

export function fail(status, message) {
  throw Object.assign(Error(message), { status })
}

function ticketKey(body) {
  if (typeof body.key !== 'string' || !/^[a-f0-9]{64}$/.test(body.key)) fail(400, 'Invalid ticket key.')
  return body.key
}

export function createRouter(queue, secret) {
  const expected = digest('Bearer ' + secret)
  return (path, body, auth) => {
    if (path.startsWith('/api/staff/') && !timingSafeEqual(digest(auth || ''), expected)) {
      fail(401, 'Invalid staff key.')
    }
    try {
      switch (path) {
        case '/api/queue': return queue.summary()
        case '/api/join': return queue.join(ticketKey(body))
        case '/api/ticket': return queue.recover(ticketKey(body))
        case '/api/staff/queue': return queue.dashboard()
        case '/api/staff/walk-in': return queue.walkIn(ticketKey(body))
        case '/api/staff/call':
          if (!Number.isSafeInteger(body.head)) fail(400, 'Missing ticket number.')
          return queue.call(body.head)
        default: fail(404, 'Unknown request.')
      }
    } catch (error) {
      if (error instanceof QueueChanged) fail(409, 'Queue changed. Check the next ticket.')
      if (error instanceof TicketUnavailable) fail(404, 'Ticket unavailable. Check your private link or ask staff.')
      throw error
    }
  }
}
