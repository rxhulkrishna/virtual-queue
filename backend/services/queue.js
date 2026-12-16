import { createHash } from 'node:crypto'

const RECEIPT_SECONDS = 86400
export class TicketUnavailable extends Error {}
export class TicketExpired extends Error {}
export class QueueChanged extends Error {}

export function createQueue(repo, returnSeconds = 180) {
  function ticket(key, source, create) {
    const hash = createHash('sha256').update(key).digest('hex')
    if (create) repo.insert(hash, source)
    const visit = repo.find(hash, source)
    if (!visit) throw new TicketUnavailable()
    if (source === 'walk-in') return { id: visit.id }

    const { id, status, returnBy, resolvedAt } = visit
    const now = repo.now()
    if (resolvedAt !== null && now >= resolvedAt + RECEIPT_SECONDS) throw new TicketExpired()
    return {
      id, status, returnBy, resolvedAt,
      returnElapsed: status === 'called' && now >= returnBy,
      ahead: status === 'waiting' ? repo.ahead(id) : 0,
      current: repo.active()?.id ?? null
    }
  }

  return {
    summary: () => repo.read(() => ({ count: repo.count(), current: repo.active()?.id ?? null })),
    dashboard: () => repo.read(() => {
      const active = repo.active()
      return {
        current: active?.id ?? null,
        active: active ? { ...active, canMarkMissed: active.status === 'called' && repo.now() >= active.returnBy } : null,
        waiting: repo.waiting()
      }
    }),
    join: key => repo.write(() => ticket(key, 'visitor', true)),
    recover: key => repo.read(() => ticket(key, 'visitor', false)),
    walkIn: key => repo.write(() => ticket(key, 'walk-in', true)),
    call(head) {
      return repo.write(() => {
        const visit = repo.visit(head)
        // A closed legacy ticket records a call without an original timestamp.
        if (visit?.calledAt != null || visit?.status === 'closed') return { id: head }
        if (repo.active()) throw new QueueChanged('Resolve the active ticket before calling the next visitor.')
        if (repo.first() !== head) throw new QueueChanged('The queue has changed. Refresh and call the next ticket.')
        const now = repo.now()
        repo.markCalled(head, now, now + returnSeconds)
        return { id: head }
      })
    },
    transition(id, action) {
      return repo.write(() => {
        const visit = repo.visit(id)
        const now = repo.now()
        if (action === 'arrive' && visit?.arrivedAt != null) return { id }
        if (action === 'recall' && visit?.recalledAt != null) return { id }
        if (visit?.status === action) return { id }

        const valid = {
          arrive: visit?.status === 'called',
          recall: visit?.status === 'called',
          completed: visit?.status === 'arrived',
          missed: visit?.status === 'called' && now >= visit.returnBy,
          cancelled: ['waiting', 'called', 'arrived'].includes(visit?.status)
        }
        if (!Object.hasOwn(valid, action) || !valid[action]) {
          throw new QueueChanged('This action is no longer available for that ticket.')
        }
        if (action === 'arrive') repo.arrive(id, now)
        else if (action === 'recall') repo.recall(id, now, now + returnSeconds)
        else repo.resolve(id, action, now)
        return { id }
      })
    }
  }
}
