import { createHash, randomBytes } from 'node:crypto'

// A new process must invalidate in-memory browser snapshots, including after a restore.
const epoch = randomBytes(16).toString('hex')
export const snapshotVersion = Symbol('snapshotVersion')

export function versionFor(state, view) {
  const parts = [epoch, state.id, view, state.publicRevision]
  if (view === 'display') parts.push(state.codeExpiry)
  else parts.push(state.ticketRevision, state.nextReturn)
  if (view === 'staff') parts.push(state.staffRevision, state.metricsRevision)
  return createHash('sha256').update(parts.join('/')).digest('base64url').slice(0, 22)
}

export function snapshot(repo, view, data, now) {
  // Read the revision inside the same transaction and clock tick as the snapshot.
  const state = repo.liveState(data.queue, now)
  Object.defineProperty(data, snapshotVersion, { value: versionFor(state, view) })
  return data
}

export function sectionVersion(queue, revision) {
  return epoch + '/' + queue + '/' + revision
}
