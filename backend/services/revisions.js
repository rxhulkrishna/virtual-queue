import { createHash, randomBytes } from 'node:crypto'

// A new process must invalidate in-memory browser snapshots, including after a restore.
const epoch = randomBytes(16).toString('hex')
export const snapshotVersion = Symbol('snapshotVersion')

export function versionFor(state, view) {
  const parts = [epoch, state.id, view, state.publicRevision, state.nextResume]
  if (view === 'display') parts.push(state.codeExpiry, state.announcementRevision)
  else parts.push(state.ticketRevision, state.nextReturn)
  if (view === 'staff') parts.push(state.staffRevision, state.metricsRevision, ...state.overview)
  return createHash('sha256').update(parts.join('/')).digest('base64url').slice(0, 22)
}

// Staff selectors track entry and counts for the authorized queues only.
// Counter resumes change the version at their deadline, even without a write.
export function readState(repo, queueId, now, overviewIds = []) {
  const state = repo.liveState(queueId, now)
  if (!state) return
  state.overview = []
  state.deadline = Math.min(state.codeExpiry ?? Infinity, state.nextReturn ?? Infinity, state.nextResume ?? Infinity)
  for (const id of overviewIds) {
    if (id === queueId) continue
    const other = repo.liveState(id, now)
    if (!other) return
    state.overview.push(id, other.publicRevision, other.nextResume)
    state.deadline = Math.min(state.deadline, other.nextResume ?? Infinity)
  }
  return state
}

export function snapshot(repo, view, data, now, overviewIds) {
  // Read the revision inside the same transaction and clock tick as the snapshot.
  const state = readState(repo, data.queue, now, overviewIds)
  Object.defineProperty(data, snapshotVersion, { value: versionFor(state, view) })
  return data
}

export function sectionVersion(queue, revision) {
  return epoch + '/' + queue + '/' + revision
}
