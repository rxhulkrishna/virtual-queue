import { isDeepStrictEqual } from 'node:util'
import { fail } from '../http/errors.js'

function validateCounters(q, state) {
  const available = state.counters.filter(c => c.location === q.location).map(c => c.id)
  if (!q.counters.every(id => available.includes(id))) fail(400, 'Select counters at this location.')
  q.counters = available.filter(id => q.counters.includes(id))
}

function checkVisits(repo, queue, previous) {
  if (!previous || !repo.hasUnresolved(queue.id)) return
  if (!queue.enabled || previous.ticketPrefix !== queue.ticketPrefix) {
    fail(409, 'Finish all waiting and active visits before archiving or changing the ticket prefix.')
  }
  const counters = repo.counters(queue.id, repo.now())
  if (counters.some(c => c.active && !queue.counters.includes(c.slug))) {
    fail(409, 'Complete or transfer the visit before removing its counter.')
  }
  if (previous.counters.some(id => !queue.counters.includes(id)) &&
      !repo.countersAtLocation(queue.id).some(c => queue.counters.includes(c.slug) && !c.unavailable)) {
    fail(409, 'Keep an open counter assigned until the queue is empty.')
  }
}

export function createSettings(repo) {
  return (session, { action, item, revision, create }) => {
    const company = session?.companyId
    if (!company || session.role !== 'admin') fail(403, 'Company administrator access is required.')
    if (action === undefined) return repo.read(() => repo.companySettings(company))
    return repo.write(() => {
      const state = repo.companySettings(company)
      if (action === 'company' && (create || item.id !== company)) fail(403, 'Choose your own company.')
      if (['queue', 'counter'].includes(action) && !state.locations.some(l => l.id === item.location)) {
        fail(400, 'Select a location in your company.')
      }
      const previous = action === 'company' ? state.company : state[action + 's'].find(row =>
        row.id === item.id && (action !== 'counter' || row.location === item.location))
      if (action === 'queue') validateCounters(item, state)
      if (revision !== state.revision) {
        if (revision + 1 === state.revision && previous && isDeepStrictEqual({ ...previous }, item)) return state
        fail(409, 'Settings have changed. Reload before saving again.')
      }
      if (create && (previous || (action === 'queue' && repo.receiptQueue(item.id)))) {
        fail(409, 'That ID is unavailable. Choose another ID.')
      }
      if (!create && !previous) fail(404, 'This item is unavailable.')
      if (action === 'company') repo.renameCompany(company, item.label)
      if (action === 'location') repo.saveLocation(company, item)
      if (action === 'counter') repo.saveCounter(company, item)
      if (action === 'queue') {
        if (previous && previous.location !== item.location) fail(409, 'A queue cannot move to a different location.')
        checkVisits(repo, item, previous)
        repo.saveQueue(company, item, previous)
      }
      repo.audit(session.username, (create ? 'Created ' : 'Updated ') + action, item.id, company)
      repo.advanceSettings(company, revision)
      return repo.companySettings(company)
    })
  }
}
