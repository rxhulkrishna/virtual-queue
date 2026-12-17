import { createHash, randomBytes, randomInt } from 'node:crypto'
import { checkJoinLocation } from './geolocation.js'
import { readPushSubscription } from './push.js'
import { waitEstimate } from './wait-estimate.js'

const RECEIPT_SECONDS = 86400
const JOIN_CODE_SECONDS = 300
const MAIN = 'main'
const ticketNumber = ({ id, number }) => ({ id, number })
const hash = value => createHash('sha256').update(value).digest('hex')
const INTAKE_STATES = { close: 'draining', end: 'ended', open: 'open' }

function intakeStatus(queue, waiting) {
  const { intakeState: state, waitingCapacity: capacity, intakeMessage: message, intakeRevision: revision } = queue
  return { state, capacity, full: capacity !== null && waiting >= capacity, message, revision }
}

export class TicketUnavailable extends Error {}
export class TicketExpired extends Error {}
export class QueueChanged extends Error {}
export class JoinCodeRequired extends Error {}

export function createQueue(repo, returnSeconds = 180, geofences = new Map(), pushPublicKey = null) {
  function getQueue(id, options) {
    const queue = repo.queue(id, options)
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
    const queue = getQueue(queueId, { includeDisabled: true })
    const ahead = waiting ? repo.ahead(queueId, position) : 0
    const pushKey = waiting || status === 'called' ? pushPublicKey : null
    const counter = repo.namedCounter(ticket.counterId)
    const arrival = status === 'called' ? repo.arrivalByTicket(id) : null
    return {
      id, number, status, returnBy, resolvedAt, queue: queueId, label: queue.label,
      paused: Boolean(queue.paused), message: queue.pauseMessage,
      returnElapsed: status === 'called' && now >= returnBy,
      ahead,
      waitEstimate: waiting ? waitEstimate(repo, queue, ahead, now) : null,
      pushPublicKey: pushKey,
      pushSubscribed: Boolean(pushKey && repo.hasPushSubscription(id, now)),
      deferAhead: waiting ? repo.count(queueId) - 1 : 0,
      canDefer: waiting && deferredAt === null,
      canLeave: waiting,
      counter: counter?.slug ?? null,
      counterLabel: counter?.label ?? null,
      arrivalCode: arrival && arrival.expiresAt > now && arrival.usedAt === null ? arrival.code : null,
      current: repo.calls(queueId)[0]?.id ?? null
    }
  }

  function createTicket(key, source, queueId, joinCode, location) {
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
      if (repo.trackingKey(keyHash)) throw new TicketUnavailable()
      if (source === 'visitor') {
        checkJoinCode(queue, joinCode, now)
        const geofence = geofences.get(queueId)
        if (geofence) checkJoinLocation(geofence, location)
      }
      repo.insert(keyHash, source, queueId)
      ticket = repo.find(keyHash)
      if (source === 'walk-in') repo.event(queueId, 'intervention', now)
    }
    return source === 'walk-in'
      ? { ...ticketNumber(ticket), trackingVersion: ticket.trackingVersion }
      : ticketView(ticket, now)
  }

  function issueArrival(ticket, counter, now) {
    const previous = repo.arrivalByTicket(ticket)?.code
    repo.purgeArrival(now)
    let code
    do {
      code = String(randomInt(100_000_000)).padStart(8, '0')
    } while (code === previous || repo.hasArrivalCode(code))
    repo.issueArrival(ticket, counter, code, now + returnSeconds)
    if (pushPublicKey) repo.schedulePush(ticket, now, now + returnSeconds)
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
      const queue = getQueue(queueId)
      const { label, location, paused, pauseMessage, joinCodeRequired } = queue
      const count = repo.count(queueId)
      return {
        queue: queueId, label, location, count, paused: Boolean(paused), intake: intakeStatus(queue, count),
        message: pauseMessage, calls: repo.calls(queueId), joinCodeRequired: Boolean(joinCodeRequired),
        geolocationRequired: geofences.has(queueId)
      }
    }),
    dashboard: (queueId = MAIN, counterSlug) => repo.read(() => {
      const queue = getQueue(queueId)
      const { label, location, paused, pauseMessage, joinCodeRequired } = queue
      const counter = getCounter(queueId, counterSlug)
      const ticket = repo.active(queueId, counter.id)
      let active = null
      if (ticket) {
        const { id, number, source, status, calledAt, returnBy, recalledAt, arrivedAt, resolvedAt } = ticket
        active = { id, number, source, status, calledAt, returnBy, recalledAt, arrivedAt, resolvedAt,
          canMarkMissed: status === 'called' && repo.now() >= returnBy }
        if (source === 'walk-in') active.trackingVersion = ticket.trackingVersion
      }
      const waiting = repo.waiting(queueId)
      return {
        current: ticket?.number ?? null, active, waiting, intake: intakeStatus(queue, waiting.length),
        queue: queueId, label, location, paused: Boolean(paused), message: pauseMessage, joinCodeRequired: Boolean(joinCodeRequired),
        counter: counter.slug,
        counters: repo.counters(queueId).map(c => ({
          id: c.slug, label: c.label, paused: Boolean(c.paused), active: c.active, busy: Boolean(c.busy)
        }))
      }
    }),
    join: (key, queue = MAIN, joinCode, location) => repo.write(() => createTicket(key, 'visitor', queue, joinCode, location)),
    recover: key => repo.read(() => ticketView(repo.findTracking(hash(key)))),
    setPushSubscription: (key, subscription) => repo.write(() => {
      const ticket = repo.findTracking(hash(key))
      const now = repo.now()
      requireShareable(ticket, now)
      if (subscription === null) {
        repo.removePushSubscription(ticket.id)
        return { pushSubscribed: false }
      }
      if (!pushPublicKey || !['waiting', 'called'].includes(ticket.status)) {
        throw new QueueChanged('Call alerts are unavailable for this ticket.')
      }
      const changed = repo.savePushSubscription(ticket.id, readPushSubscription(subscription, now), now)
      if (changed && ticket.status === 'called' && ticket.returnBy > now) {
        repo.schedulePush(ticket.id, now, ticket.returnBy)
      }
      return { pushSubscribed: true }
    }),
    visitorAction: (key, action) => repo.write(() => {
      const ticket = repo.findTracking(hash(key))
      const now = repo.now()
      requireShareable(ticket, now)
      changeWaiting(ticket, action, now, false)
      return ticketView(repo.visit(ticket.id), now)
    }),
    walkIn: (key, queue = MAIN) => repo.write(() => createTicket(key, 'walk-in', queue)),
    reissueWalkIn(id, key, trackingVersion, queueId, operator) {
      return repo.write(() => {
        getQueue(queueId)
        const visit = repo.visit(id)
        if (visit?.queueId !== queueId || visit.source !== 'walk-in') throw new TicketUnavailable()

        const keyHash = hash(key)
        const existing = repo.trackingKey(keyHash)
        if (existing?.ticketId === id && existing.version === trackingVersion + 1 && existing.version === visit.trackingVersion) {
          return { ...ticketNumber(visit), trackingVersion: visit.trackingVersion }
        }
        if (visit.trackingVersion !== trackingVersion) throw new QueueChanged('This tracking link changed. Refresh and verify the claim again.')
        if (!['waiting', 'called', 'arrived'].includes(visit.status)) {
          throw new QueueChanged('Tracking links can only be replaced while the visit is open.')
        }
        if (existing || repo.find(keyHash)) throw new QueueChanged('Use a new tracking key for this replacement.')

        const replacement = trackingVersion + 1
        const now = repo.now()
        repo.replaceTrackingKey(id, keyHash, replacement, now, operator)
        repo.event(queueId, 'intervention', now)
        return { ...ticketNumber(visit), trackingVersion: replacement }
      })
    },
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

        if (queue.intakeState === 'ended') throw new QueueChanged('Open service before calling a ticket.')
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
    transfer(id, queueId, sourceSlug, targetSlug, requestId, operator) {
      return repo.write(() => {
        const requestHash = hash(requestId)
        const previous = repo.transferRequest(requestHash)
        if (previous) {
          if (previous.ticketId !== id || previous.queueId !== queueId ||
              repo.namedCounter(previous.fromCounterId)?.slug !== sourceSlug ||
              repo.namedCounter(previous.toCounterId)?.slug !== targetSlug) {
            throw new QueueChanged('This transfer was already submitted for a different visit or counter.')
          }
          return { ...ticketNumber(repo.visit(id)), counter: targetSlug }
        }
        getQueue(queueId)
        const source = getCounter(queueId, sourceSlug)
        const target = getCounter(queueId, targetSlug)
        if (source.id === target.id) throw new QueueChanged('Choose a different counter.')
        const visit = scopedVisit(id, queueId, source)
        if (!['called', 'arrived'].includes(visit.status)) throw new QueueChanged('Only active visits can be transferred.')
        if (target.paused || target.busy) throw new QueueChanged('Choose an available counter for this queue.')
        const now = repo.now()
        repo.transferVisit(id, target.id, visit.status === 'called' ? now + returnSeconds : visit.returnBy)
        if (visit.status === 'called') issueArrival(id, target.id, now)
        repo.recordTransfer(requestHash, id, queueId, source.id, target.id, now, operator)
        repo.event(queueId, 'intervention', now)
        return { ...ticketNumber(visit), counter: target.slug }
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
