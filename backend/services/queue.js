import { createHash, randomBytes, randomInt } from 'node:crypto'

const RECEIPT_SECONDS = 86400
const JOIN_CODE_SECONDS = 300
const MAIN = 'main'
const ticketNumber = ({ id, number }) => ({ id, number })
const hash = value => createHash('sha256').update(value).digest('hex')

export class TicketUnavailable extends Error {}
export class TicketExpired extends Error {}
export class QueueChanged extends Error {}
export class JoinCodeRequired extends Error {}

export function createQueue(repo, returnSeconds = 180) {
  function getQueue(id) {
    const queue = repo.queue(id)
    if (!queue) throw new TicketUnavailable('Queue unavailable.')
    return queue
  }

  function getCounter(queue, slug) {
    const counters = repo.counters(queue)
    const counter = slug === undefined ? counters[0] : counters.find(c => c.slug === slug)
    if (!counter) throw new TicketUnavailable('Counter unavailable for this queue.')
    return counter
  }

  function checkJoinCode(queue, code, now) {
    if (!queue.joinCodeRequired && code === undefined) return
    if (code === undefined) throw new JoinCodeRequired('Scan the current join QR or ask staff for help.')
    if (hash(code) !== queue.joinCodeHash || queue.joinCodeExpiresAt <= now) {
      throw new QueueChanged('This join code is no longer valid. Scan the current join QR or ask staff for help.')
    }
  }

  function requireShareable(ticket, now) {
    if (!ticket?.shareable) throw new TicketUnavailable()
    if (ticket.resolvedAt !== null && now >= ticket.resolvedAt + RECEIPT_SECONDS) throw new TicketExpired()
  }

  function ticketView(ticket, now = repo.now()) {
    requireShareable(ticket, now)
    const { id, number, status, returnBy, resolvedAt, queueId, position, deferredAt } = ticket
    const waiting = status === 'waiting'
    const queue = getQueue(queueId)
    const counter = repo.namedCounter(ticket.counterId)
    const arrival = status === 'called' ? repo.arrivalByTicket(id) : null
    return {
      id, number, status, returnBy, resolvedAt, queue: queueId, label: queue.label,
      paused: Boolean(queue.paused), message: queue.pauseMessage,
      returnElapsed: status === 'called' && now >= returnBy,
      ahead: waiting ? repo.ahead(queueId, position) : 0,
      deferAhead: waiting ? repo.count(queueId) - 1 : 0,
      canDefer: waiting && deferredAt === null,
      canLeave: waiting,
      counter: counter?.slug ?? null,
      counterLabel: counter?.label ?? null,
      arrivalCode: arrival && arrival.expiresAt > now && arrival.usedAt === null ? arrival.code : null,
      current: repo.calls(queueId)[0]?.id ?? null
    }
  }

  function createTicket(key, source, queueId, joinCode) {
    const keyHash = hash(key)
    let ticket = repo.find(keyHash)
    const now = repo.now()
    if (ticket) {
      if (ticket.source !== source || ticket.queueId !== queueId) throw new TicketUnavailable()
    } else {
      const queue = getQueue(queueId)
      if (queue.paused) throw new QueueChanged(queue.pauseMessage || 'This queue is paused. Check with staff.')
      if (source === 'visitor') checkJoinCode(queue, joinCode, now)
      repo.insert(keyHash, source, queueId)
      ticket = repo.find(keyHash)
      if (source === 'walk-in') repo.event(queueId, 'intervention', now)
    }
    return source === 'walk-in' ? ticketNumber(ticket) : ticketView(ticket, now)
  }

  function issueArrival(ticket, counter, now) {
    const previous = repo.arrivalByTicket(ticket)?.code
    repo.purgeArrival(now)
    let code
    do {
      code = String(randomInt(100_000_000)).padStart(8, '0')
    } while (code === previous || repo.hasArrivalCode(code))
    repo.issueArrival(ticket, counter, code, now + returnSeconds)
  }

  function changeWaiting(ticket, action, now, assisted) {
    if (!ticket) throw new TicketUnavailable()
    if ((action === 'defer' && ticket.deferredAt !== null) || (action === 'leave' && ticket.status === 'left')) return
    if (ticket.status !== 'waiting') throw new QueueChanged('This ticket is no longer waiting.')
    if (action === 'defer') repo.defer(ticket.id, ticket.queueId, now)
    else repo.resolve(ticket.id, 'left', now)
    if (assisted) repo.event(ticket.queueId, 'intervention', now)
  }

  function scopedVisit(id, queueId, counter) {
    const ticket = repo.visit(id)
    if (!ticket || ticket.queueId !== queueId || (ticket.counterId !== null && ticket.counterId !== counter.id)) {
      throw new TicketUnavailable()
    }
    return ticket
  }

  return {
    queueProfiles: ids => repo.read(() => ids.map(id => getQueue(id)).map(({ id, label, location }) => ({ id, label, location }))),
    summary: (queueId = MAIN) => repo.read(() => {
      getQueue(queueId)
      return { count: repo.count(queueId), current: repo.calls(queueId)[0]?.id ?? null }
    }),
    display: (queueId = MAIN) => repo.read(() => {
      const { label, location, paused, pauseMessage, joinCodeRequired } = getQueue(queueId)
      return {
        queue: queueId, label, location, count: repo.count(queueId), paused: Boolean(paused),
        message: pauseMessage, calls: repo.calls(queueId), joinCodeRequired: Boolean(joinCodeRequired)
      }
    }),
    dashboard: (queueId = MAIN, counterSlug) => repo.read(() => {
      const { label, location, paused, pauseMessage, joinCodeRequired } = getQueue(queueId)
      const counter = getCounter(queueId, counterSlug)
      const ticket = repo.active(queueId, counter.id)
      let active = null
      if (ticket) {
        const { id, number, source, status, calledAt, returnBy, recalledAt, arrivedAt, resolvedAt } = ticket
        active = { id, number, source, status, calledAt, returnBy, recalledAt, arrivedAt, resolvedAt,
          canMarkMissed: status === 'called' && repo.now() >= returnBy }
      }
      return {
        current: ticket?.number ?? null, active, waiting: repo.waiting(queueId),
        queue: queueId, label, location, paused: Boolean(paused), message: pauseMessage, joinCodeRequired: Boolean(joinCodeRequired),
        counter: counter.slug,
        counters: repo.counters(queueId).map(c => ({
          id: c.slug, label: c.label, paused: Boolean(c.paused), active: c.active, busy: Boolean(c.busy)
        }))
      }
    }),
    join: (key, queue = MAIN, joinCode) => repo.write(() => createTicket(key, 'visitor', queue, joinCode)),
    recover: key => repo.read(() => ticketView(repo.find(hash(key)))),
    visitorAction: (key, action) => repo.write(() => {
      const ticket = repo.find(hash(key))
      const now = repo.now()
      requireShareable(ticket, now)
      changeWaiting(ticket, action, now, false)
      return ticketView(repo.visit(ticket.id), now)
    }),
    walkIn: (key, queue = MAIN) => repo.write(() => createTicket(key, 'walk-in', queue)),
    call(head, queueId = MAIN, counterSlug, requestId) {
      return repo.write(() => {
        const queue = getQueue(queueId)
        const counter = getCounter(queueId, counterSlug)
        const requestHash = requestId && hash(requestId)
        if (requestHash) {
          const request = repo.callRequest(requestHash)
          if (request) {
            if (request.queueId !== queueId || request.counterId !== counter.id) {
              throw new QueueChanged('This call was already submitted for a different counter.')
            }
            return ticketNumber(repo.visit(request.ticketId))
          }
        } else {
          const visit = repo.visit(head)
          if (visit?.queueId === queueId && visit.counterId === counter.id &&
              (visit.calledAt !== null || visit.status === 'closed')) return ticketNumber(visit)
        }

        if (queue.paused || counter.paused) throw new QueueChanged('Resume this queue and counter before calling a ticket.')
        if (counter.busy) throw new QueueChanged('Resolve the active ticket before calling the next visitor.')
        const id = repo.first(queueId)
        if (!id || (!requestHash && id !== head)) throw new QueueChanged('The queue has changed. Refresh and call the next ticket.')
        const now = repo.now()
        repo.markCalled(id, counter.id, now, now + returnSeconds)
        issueArrival(id, counter.id, now)
        if (requestHash) repo.recordCall(requestHash, queueId, counter.id, id)
        return ticketNumber(repo.visit(id))
      })
    },
    transition(id, action, queueId = MAIN, counterSlug) {
      return repo.write(() => {
        const counter = getCounter(queueId, counterSlug)
        const visit = scopedVisit(id, queueId, counter)
        const now = repo.now()
        if (action === 'leave' || action === 'defer') {
          changeWaiting(visit, action, now, true)
          return ticketNumber(visit)
        }
        if (action === 'arrive' && visit.arrivedAt !== null) return ticketNumber(visit)
        if (action === 'recall' && visit.recalledAt !== null) return ticketNumber(visit)
        if (visit.status === action) return ticketNumber(visit)

        const valid = {
          arrive: visit.status === 'called',
          recall: visit.status === 'called',
          completed: visit.status === 'arrived',
          missed: visit.status === 'called' && now >= visit.returnBy,
          cancelled: ['waiting', 'called', 'arrived'].includes(visit.status)
        }
        if (!Object.hasOwn(valid, action) || !valid[action]) throw new QueueChanged('This action is no longer available for that ticket.')
        if (action === 'arrive') {
          repo.arrive(id, now)
          repo.consumeArrival(id, now)
        } else if (action === 'recall') {
          repo.recall(id, now, now + returnSeconds)
          issueArrival(id, counter.id, now)
        } else {
          repo.resolve(id, action, now)
          repo.consumeArrival(id, now)
        }
        repo.event(queueId, ['completed', 'missed'].includes(action) ? action : 'intervention', now)
        return ticketNumber(visit)
      })
    },
    checkIn(code, queueId = MAIN, counterSlug) {
      return repo.write(() => {
        const counter = getCounter(queueId, counterSlug)
        const arrival = repo.arrivalByCode(counter.id, code)
        const now = repo.now()
        const visit = arrival && repo.visit(arrival.ticketId)
        if (!visit || visit.queueId !== queueId || visit.counterId !== counter.id ||
            arrival.expiresAt <= now || (visit.status !== 'called' && !(arrival.usedAt !== null && visit.status === 'arrived'))) {
          throw new QueueChanged('This arrival code is unavailable for this counter. Check the ticket or mark arrival with staff.')
        }
        if (arrival.usedAt === null) {
          repo.arrive(visit.id, now)
          repo.consumeArrival(visit.id, now)
        }
        return ticketNumber(visit)
      })
    },
    pause(queueId, counterSlug, paused, message) {
      return repo.write(() => {
        const queue = getQueue(queueId)
        if (counterSlug !== undefined) {
          const counter = getCounter(queueId, counterSlug)
          repo.counterPause(counter.id, paused)
        } else {
          repo.queuePause(queueId, paused, paused ? message : '')
        }
        return { paused }
      })
    },
    joinCode(queueId) {
      return repo.write(() => {
        getQueue(queueId)
        const code = randomBytes(16).toString('hex')
        const expiresAt = repo.now() + JOIN_CODE_SECONDS
        repo.setJoinCode(queueId, hash(code), expiresAt)
        return { code, expiresAt }
      })
    },
    metrics(queueId, start, end) {
      return repo.read(() => {
        getQueue(queueId)
        const now = repo.now()
        const from = start ?? Math.floor(now / 86400) * 86400
        const to = end ?? now + 1
        if (from >= to || to - from > 31 * 86400) {
          throw new QueueChanged('Choose a shift window no longer than 31 days.')
        }
        return { start: from, end: to, ...repo.metrics(queueId, from, to) }
      })
    }
  }
}
