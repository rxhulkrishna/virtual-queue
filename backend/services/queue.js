import { createHash } from 'node:crypto'

export class TicketUnavailable extends Error {}
export class QueueChanged extends Error {}

export function createQueue(repo) {
  function ticket(key, source, create) {
    const hash = createHash('sha256').update(key).digest('hex')
    if (create) repo.insert(hash, source)
    const record = repo.find(hash, source)
    if (!record) throw new TicketUnavailable()
    if (source === 'walk-in') return { id: record.id }
    return { ...record, ahead: repo.ahead(record.id), current: repo.current() }
  }

  return {
    summary: () => repo.read(() => ({ count: repo.count(), current: repo.current() })),
    dashboard: () => repo.read(() => ({ current: repo.current(), waiting: repo.waiting() })),
    join: key => repo.write(() => ticket(key, 'visitor', true)),
    recover: key => repo.read(() => ticket(key, 'visitor', false)),
    walkIn: key => repo.write(() => ticket(key, 'walk-in', true)),
    call(head) {
      return repo.write(() => {
        // Retrying a call for an already called ticket must never advance the line.
        if (repo.first() === head) repo.markCalled(head)
        else if (repo.status(head) !== 'called') throw new QueueChanged()
        return { id: head }
      })
    }
  }
}
