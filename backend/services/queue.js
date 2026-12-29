import { createHash, randomBytes, randomInt } from 'node:crypto'
import { readState, snapshot, sectionVersion } from './revisions.js'

const RECEIPT_SECONDS = 86400
const JOIN_CODE_SECONDS = 300
const MAIN = 'main'
const hash = value => createHash('sha256').update(value).digest('hex')

const INTAKE_STATES = { close: 'draining', end: 'ended', open: 'open' }

function intakeStatus(queue, waiting) {
  const { intakeState: state, waitingCapacity: capacity, intakeMessage: message, intakeRevision: revision } = queue
  return { state, capacity, full: capacity !== null && waiting >= capacity, message, revision }
}

function availability(queue, counters) {
  // An occupied counter is still staffed and can serve the waiting line.
  const total = counters.length
  const paused = counters.filter(c => c.paused).length
  const closed = counters.filter(c => c.closed).length
  const available = total - paused - closed
  const allowJoinWhilePaused = Boolean(queue.allowJoinWhilePaused)
  const blocked = !available && !(paused && allowJoinWhilePaused)
  return { total, available, paused, closed, allowJoinWhilePaused, blocked }
}

export class TicketUnavailable extends Error {}
export class TicketExpired extends Error {}
export class QueueChanged extends Error {
  constructor(message, code) {
    super(message)
    this.code = code
  }
}
export class JoinCodeRequired extends Error {}

export function createQueue(repo, returnSeconds = 180) {
  const compactPrefix = ticketPrefix => ticketPrefix === 'A' ? {} : { ticketPrefix }
  const ticketNumber = ({ id, number, queueId, issuedPrefix }) =>
    ({ id, number, ...compactPrefix(issuedPrefix ?? getQueue(queueId).ticketPrefix) })

  function getQueue(id) {
    const queue = repo.queue(id)
    if (!queue) throw new TicketUnavailable('Queue unavailable.')
    return queue
  }

  function getCounter(queue, slug, counters = repo.counters(queue, repo.now())) {
    const counter = slug === undefined ? counters[0] : counters.find(c => c.slug === slug)
    if (!counter) throw new TicketUnavailable('Counter unavailable for this queue.')
    return counter
  }

  function overview(queue, now, counters = repo.counters(queue.id, now)) {
    const { id, label, companyId, locationId, location, paused } = queue
    const count = repo.count(id)
    return { id, label, ticketPrefix: queue.ticketPrefix, companyId, locationId, location, count, paused: Boolean(paused),
      intake: intakeStatus(queue, count), availability: availability(queue, counters) }
  }

  function validJoinCode(queue, code, now) {
    return typeof code === 'string' && /^[a-f0-9]{32}$/.test(code) &&
      queue.joinCodeExpiresAt > now && hash(code) === queue.joinCodeHash
  }

  function checkJoinCode(queue, code, now) {
    if (!queue.joinCodeRequired && code === undefined) return
    if (code === undefined) throw new JoinCodeRequired('Scan the current join QR or ask staff for help.')
    if (!validJoinCode(queue, code, now)) {
      throw new QueueChanged('This join code is no longer valid. Scan the current join QR or ask staff for help.')
    }
  }

  function requireShareable(ticket, now) {
    if (!ticket?.shareable) throw new TicketUnavailable()
    if (ticket.resolvedAt !== null && now >= ticket.resolvedAt + RECEIPT_SECONDS) throw new TicketExpired()
  }

  function estimate(queue, counters, ahead, now) {
    if (queue.paused || queue.intakeState === 'ended') return null
    const open = counters.filter(c => !c.paused && !c.closed)
    if (!open.length) return null
    const times = repo.recentService(queue.id, now).map(row => row.seconds).sort((a, b) => a - b)
    if (times.length < 5) return null
    const busy = open.filter(c => c.busy).length
    const rounds = Math.floor((ahead + busy) / open.length)
    if (!rounds) return { low: 0, high: 1 }
    const low = Math.floor(times[Math.floor(times.length * 0.25)] * (rounds - (busy ? 0.5 : 0)) / 60)
    const high = Math.ceil(times[Math.floor(times.length * 0.75)] * rounds / 60)
    return { low, high: Math.max(low + 1, high) }
  }

  function ticketView(ticket, now = repo.now()) {
    requireShareable(ticket, now)
    const { id, number, status, returnBy, resolvedAt, queueId, position, deferredAt } = ticket
    const waiting = status === 'waiting'
    const queue = repo.receiptQueue(queueId)
    const counter = repo.namedCounter(ticket.counterId)
    const arrival = status === 'called' ? repo.arrivalByTicket(id) : null
    const counters = repo.counters(queueId, now)
    const ahead = waiting ? repo.ahead(queueId, position) : 0
    const view = {
      companyName: queue.companyName,
      estimatedWait: waiting ? estimate(queue, counters, ahead, now) : null,
      id, number, status, returnBy, resolvedAt, queue: queueId, label: queue.label, ticketPrefix: ticket.issuedPrefix ?? queue.ticketPrefix,
      recalledAt: ticket.recalledAt, serverTime: now,
      paused: Boolean(queue.paused), message: queue.pauseMessage,
      availability: availability(queue, counters),
      returnElapsed: status === 'called' && now >= returnBy,
      ahead,
      deferAhead: waiting ? repo.count(queueId) - 1 : 0,
      canDefer: waiting && deferredAt === null,
      canLeave: waiting,
      counter: counter?.slug ?? null,
      counterLabel: counter?.label ?? null,
      arrivalCode: arrival && arrival.expiresAt > now && arrival.usedAt === null ? arrival.code : null,
      current: repo.calls(queueId)[0]?.id ?? null
    }
    return queue.enabled && !queue.suspended ? snapshot(repo, 'ticket', view, now) : view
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
      if (queue.intakeState !== 'open') throw new QueueChanged(queue.intakeMessage || 'This queue is closed to new tickets. Check with staff.')
      if (queue.waitingCapacity !== null && repo.count(queueId) >= queue.waitingCapacity) {
        throw new QueueChanged('The waiting line is full. Try again when a place opens or ask staff for help.')
      }
      if (availability(queue, repo.counters(queueId, now)).blocked) {
        throw new QueueChanged('No counters are open. Wait for a counter to reopen or ask staff for help.')
      }
      if (source === 'visitor') checkJoinCode(queue, joinCode, now)
      repo.insert(keyHash, source, queueId, now)
      ticket = repo.find(keyHash)
      if (source === 'walk-in') repo.event(queueId, 'intervention', now)
    }
    return source === 'walk-in' ? ticketNumber(ticket) : ticketView(ticket, now)
  }

  function issueArrival(ticket, counter, now, returnBy) {
    const previous = repo.arrivalByTicket(ticket)?.code
    repo.purgeArrival(now)
    let code
    do {
      code = String(randomInt(100_000_000)).padStart(8, '0')
    } while (code === previous || repo.hasArrivalCode(code))
    repo.issueArrival(ticket, counter, code, returnBy)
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
    subscription: (view, queueId, counter, key, overviewIds) => repo.read(() => {
      const now = repo.now()
      let expiresAt
      if (view === 'ticket') {
        const ticket = repo.find(hash(key))
        requireShareable(ticket, now)
        queueId = ticket.queueId
        // Bound even a stream opened before the ticket is resolved. Reconnects
        // repeat the private lookup and enforce the actual receipt expiry.
        expiresAt = (ticket.resolvedAt ?? now) + RECEIPT_SECONDS
      }
      getQueue(queueId)
      if (view === 'staff') getCounter(queueId, counter)
      return { view, queueId, expiresAt, overviewIds, state: readState(repo, queueId, now, overviewIds) }
    }),
    queueProfiles: ids => repo.read(() => ids.map(id => {
      const { label, location, ticketPrefix } = getQueue(id)
      return { id, label, location, ticketPrefix }
    })),
    summary: (queueId = MAIN) => repo.read(() => {
      const { ticketPrefix } = getQueue(queueId)
      return { count: repo.count(queueId), current: repo.calls(queueId)[0]?.id ?? null, ...compactPrefix(ticketPrefix) }
    }),
    display: (queueId = MAIN, joinCode) => repo.read(() => {
      const queue = getQueue(queueId)
      const { label, location, paused, pauseMessage, joinCodeRequired } = queue
      const count = repo.count(queueId)
      const now = repo.now()
      const counters = repo.counters(queueId, now)
      const intake = intakeStatus(queue, count)
      return snapshot(repo, 'display', {
        companyName: queue.companyName,
        estimatedWait: intake.state === 'open' && !intake.full ? estimate(queue, counters, count, now) : null,
        ticketPrefix: queue.ticketPrefix,
        announcements: repo.announcements(queueId, now), serverTime: now,
        availability: availability(queue, counters),
        queue: queueId, label, location, count, paused: Boolean(paused), intake,
        message: pauseMessage, calls: repo.calls(queueId), joinCodeRequired: Boolean(joinCodeRequired),
        ...(joinCode !== undefined && { joinCodeValid: validJoinCode(queue, joinCode, now) })
      }, now)
    }),
    dashboard: (queueId = MAIN, counterSlug, previousWaitingVersion, overviewIds = [queueId]) => repo.read(() => {
      const queue = getQueue(queueId)
      const { label, location, paused, pauseMessage, joinCodeRequired } = queue
      const serverTime = repo.now()
      const counters = repo.counters(queueId, serverTime)
      const counter = getCounter(queueId, counterSlug, counters)
      const ticket = repo.active(queueId, counter.id)
      let active = null
      if (ticket) {
        const { id, number, source, status, calledAt, returnBy, recalledAt, arrivedAt, resolvedAt } = ticket
        active = { id, number, source, status, calledAt, returnBy, recalledAt, arrivedAt, resolvedAt,
          canMarkMissed: status === 'called' && serverTime >= returnBy }
      }
      const waitingVersion = sectionVersion(queueId, queue.waitingRevision)
      const metricsVersion = sectionVersion(queueId, queue.metricsRevision)
      const waiting = previousWaitingVersion === waitingVersion ? undefined :
        repo.waiting(queueId).map(({ deferredAt, ...row }) => ({ ...row, canDefer: deferredAt === null }))
      const selected = overview(queue, serverTime, counters)
      return snapshot(repo, 'staff', {
        companyName: queue.companyName,
        ticketPrefix: selected.ticketPrefix,
        queues: overviewIds.map(id => id === queueId ? selected : overview(getQueue(id), serverTime)),
        availability: selected.availability, returnSeconds: queue.returnSeconds ?? returnSeconds,
        allowJoinWhilePaused: selected.availability.allowJoinWhilePaused,
        current: ticket?.number ?? null, active, serverTime, waiting, waitingVersion, metricsVersion,
        intake: selected.intake,
        queue: queueId, label, location, paused: Boolean(paused), message: pauseMessage, joinCodeRequired: Boolean(joinCodeRequired),
        counter: counter.slug,
        counters: counters.map(c => ({
          id: c.slug, label: c.label, paused: Boolean(c.paused), active: c.active, status: c.status, busy: Boolean(c.busy),
          ...(c.closed && { closed: true }), ...(c.revision && { revision: c.revision }),
          ...(c.paused && { reason: c.reason, resumeAt: c.resumeAt })
        }))
      }, serverTime, overviewIds)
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
    changeIntake(queueId, { revision, action, capacity, message }) {
      return repo.write(() => {
        const queue = getQueue(queueId)
        const state = action === 'capacity' ? queue.intakeState : INTAKE_STATES[action]
        const nextCapacity = action === 'capacity' ? capacity : queue.waitingCapacity
        const nextMessage = action === 'open' ? '' : message ?? queue.intakeMessage
        const waiting = repo.count(queueId)
        if (state === queue.intakeState && nextCapacity === queue.waitingCapacity && nextMessage === queue.intakeMessage) {
          return { intake: intakeStatus(queue, waiting) }
        }
        if (revision !== queue.intakeRevision) throw new QueueChanged('Intake settings changed. Refresh the dashboard and try again.')
        if (action === 'close' && queue.intakeState === 'ended') {
          throw new QueueChanged('Open service before closing intake again.')
        }
        if (action === 'end' && (queue.intakeState === 'open' || repo.hasUnresolved(queueId))) {
          throw new QueueChanged('Close intake and resolve every waiting and active visit before ending service.')
        }
        repo.updateIntake(queueId, state, nextCapacity, nextMessage)
        return { intake: intakeStatus(getQueue(queueId), waiting) }
      })
    },
    call(head, queueId = MAIN, counterSlug, requestId, announce = false) {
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

        if (queue.intakeState === 'ended') throw new QueueChanged('Open service before calling a ticket.')
        if (counter.closed) throw new QueueChanged('Open the counter before calling a ticket.')
        if (queue.paused || counter.paused) throw new QueueChanged('Resume this queue and counter before calling a ticket.')
        if (counter.busy) throw new QueueChanged('Resolve the active ticket before calling the next visitor.')
        const id = repo.first(queueId)
        if (!id || (!requestHash && id !== head)) throw new QueueChanged('The queue has changed. Refresh and call the next ticket.')
        const now = repo.now()
        const returnBy = now + (queue.returnSeconds ?? returnSeconds)
        repo.markCalled(id, counter.id, now, returnBy)
        if (announce) repo.announce(queueId, counter.id, id, 'call', now)
        issueArrival(id, counter.id, now, returnBy)
        if (requestHash) repo.recordCall(requestHash, queueId, counter.id, id)
        return ticketNumber(repo.visit(id))
      })
    },
    transfer(id, queueId, fromSlug, toSlug, requestId, username = null) {
      return repo.write(() => {
        const source = getCounter(queueId, fromSlug)
        const destination = getCounter(queueId, toSlug)
        const requestHash = hash(requestId)
        const request = repo.transferRequest(requestHash)
        if (request) {
          if (request.ticketId !== id || request.queueId !== queueId || request.fromCounterId !== source.id ||
              request.toCounterId !== destination.id || request.username !== username) {
            throw new QueueChanged('This request ID was already used for a different transfer.')
          }
          return ticketNumber(repo.visit(id))
        }
        const visit = repo.visit(id)
        if (!visit || visit.queueId !== queueId) throw new TicketUnavailable('Ticket unavailable for this queue.')
        if (visit.counterId !== source.id || !['called', 'arrived'].includes(visit.status)) {
          throw new QueueChanged('This ticket is no longer active at the selected counter.')
        }
        if (source.id === destination.id) throw new QueueChanged('Choose a different counter.')
        if (destination.closed || destination.paused || destination.busy) throw new QueueChanged('That counter is unavailable. Choose another counter.')
        const now = repo.now()
        repo.transfer(id, queueId, source.id, destination.id, requestHash, now, username)
        repo.event(queueId, 'intervention', now)
        return ticketNumber(visit)
      })
    },
    announce(id, queueId, counterSlug, requestId) {
      return repo.write(() => {
        const counter = getCounter(queueId, counterSlug)
        const keyHash = hash(requestId)
        const prior = repo.announcementRequest(keyHash)
        if (prior) {
          if (prior.queueId !== queueId || prior.counterId !== counter.id || prior.ticketId !== id) {
            throw new QueueChanged('This request ID was already used for another announcement.')
          }
          return { announced: true }
        }
        const active = repo.active(queueId, counter.id)
        if (active?.id !== id || active.status !== 'called') {
          throw new QueueChanged('This ticket is no longer waiting at this counter.')
        }
        repo.announce(queueId, counter.id, id, 'manual', repo.now(), keyHash)
        return { announced: true }
      })
    },
    transition(id, action, queueId = MAIN, counterSlug, announce = false) {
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
          const returnBy = now + (getQueue(queueId).returnSeconds ?? returnSeconds)
          repo.recall(id, now, returnBy)
          if (announce) repo.announce(queueId, counter.id, id, 'recall', now)
          issueArrival(id, counter.id, now, returnBy)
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
        const visit = repo.arrivalByCode(queueId, code)
        const now = repo.now()
        if (visit?.status === 'arrived' && visit.usedAt !== null && visit.counterId === counter.id && visit.expiresAt > now) {
          return ticketNumber(visit)
        }
        if (visit?.status !== 'called' || visit.usedAt !== null) {
          throw new QueueChanged('Invalid arrival code. Please try again.', 'ARRIVAL_INVALID')
        }
        if (visit.counterId !== counter.id) {
          throw new QueueChanged('This code doesn’t match the ticket at this counter.', 'ARRIVAL_COUNTER')
        }
        if (visit.expiresAt <= now) {
          const next = visit.recalledAt === null ? 'Recall the ticket to generate a new code.'
            : 'Check the ticket before marking arrival manually.'
          throw new QueueChanged('This arrival code has expired. ' + next, 'ARRIVAL_EXPIRED')
        }
        repo.arrive(visit.id, now)
        repo.consumeArrival(visit.id, now)
        return ticketNumber(visit)
      })
    },
    pause(queueId, counterSlug, paused, message, settings = {}) {
      return repo.write(() => {
        const queue = getQueue(queueId)
        if (counterSlug !== undefined) {
          const now = repo.now()
          const counters = repo.counters(queueId, now)
          const counter = getCounter(queueId, counterSlug, counters)
          const { closed = false, reason = '', durationMinutes = null, revision, confirmLast } = settings
          // Replaying the same break must not move its original deadline.
          if (Boolean(counter.paused) === paused && Boolean(counter.closed) === closed &&
              (!paused || (counter.reason === reason && counter.durationMinutes === durationMinutes))) {
            return { paused }
          }
          if (revision !== undefined && counter.revision !== revision) {
            throw new QueueChanged('Counter settings changed. Refresh the dashboard and try again.')
          }
          if (confirmLast === false && (paused || closed) && !counter.paused && !counter.closed &&
              availability(queue, counters).available === 1) {
            throw new QueueChanged('This is now the last open counter. Review the change and confirm again.')
          }
          const resumeAt = durationMinutes === null ? null : now + durationMinutes * 60
          repo.setCounter(counter.id, paused, closed, reason, durationMinutes, resumeAt, counter.revision + 1)
        } else {
          repo.queuePause(queueId, paused, paused ? message : '')
        }
        return { paused }
      })
    },
    joinCode(queueId) {
      return repo.write(() => {
        if (getQueue(queueId).intakeState === 'ended') throw new QueueChanged('Open service before creating an entry QR.')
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
