import { createHash } from 'node:crypto'
import { matchesManagedPassword, prepareManagedPassword } from './staff-auth.js'

const INVITE_SECONDS = 24 * 60 * 60
const digest = value => createHash('sha256').update(value).digest('hex')

export class CompanyConflict extends Error {}
export class CompanyAccessDenied extends Error {}
export class InvitationUnavailable extends Error {}

export function createCompanySetup(repo, staffAuth) {
  function queueView(id) {
    const queue = repo.queue(id)
    return { id, label: queue.label, location: queue.locationId, locationLabel: queue.location,
      counters: repo.counters(id).map(counter => ({ id: counter.slug, label: counter.label })) }
  }

  function canUseQueues(company, ids) {
    const allowed = new Set(repo.companyQueueIds(company))
    return ids.every(id => allowed.has(id))
  }

  return {
    overview: company => repo.read(() => ({
      company, locations: repo.companyLocations(company), queues: repo.companyQueueIds(company).map(queueView)
    })),
    createQueue(company, { queue, label, location, locationLabel, counters }) {
      return repo.write(() => {
        const existing = repo.queue(queue, { includeDisabled: true })
        if (existing) {
          if (existing.companyId === company && existing.managed && existing.locationId === location &&
              existing.location === locationLabel && existing.label === label) {
            const view = queueView(queue)
            const labels = new Map(view.counters.map(counter => [counter.id, counter.label]))
            if (counters.length === labels.size && counters.every(counter => labels.get(counter.id) === counter.label)) return view
          }
          throw new CompanyConflict('This queue ID is already in use. Choose a different queue ID.')
        }

        const savedLocation = repo.companyLocation(company, location)
        if (savedLocation && savedLocation.label !== locationLabel) {
          throw new CompanyConflict('Use the existing location name or choose a new location ID.')
        }
        if (!savedLocation) repo.insertCompanyLocation(company, location, locationLabel)

        const counterIds = counters.map(counter => {
          const saved = repo.companyCounter(company, location, counter.id)
          if (saved && saved.label !== counter.label) {
            throw new CompanyConflict('Use the existing counter name or choose a new counter ID.')
          }
          return (saved ?? repo.insertCompanyCounter(company, location, counter.id, counter.label)).id
        })
        repo.insertCompanyQueue(company, location, queue, label, counterIds)
        return queueView(queue)
      })
    },
    invite(company, operator, username, queues, key) {
      return repo.write(() => {
        if (!canUseQueues(company, queues)) throw new CompanyAccessDenied('Choose queues from your company.')
        const keyHash = digest(key)
        const queueIds = JSON.stringify([...queues].sort())
        const now = repo.now()
        const previous = repo.staffInvitation(keyHash)
        if (previous?.companyId === company && previous.username === username &&
            previous.queueIds === queueIds && previous.expiresAt > now) {
          return { username, expiresAt: previous.expiresAt }
        }
        if (previous || staffAuth.isConfigured(username) || repo.managedStaff(username) || repo.hasActiveInvitation(username, now)) {
          throw new CompanyConflict('This username or invitation is unavailable. Choose another username or wait for the earlier invitation to expire.')
        }
        const expiresAt = now + INVITE_SECONDS
        repo.insertInvitation(keyHash, company, username, queueIds, operator, expiresAt)
        return { username, expiresAt }
      })
    },
    activate(key, password) {
      return repo.write(() => {
        const keyHash = digest(key)
        const invite = repo.staffInvitation(keyHash)
        const now = repo.now()
        const unavailable = () => new InvitationUnavailable('This staff invitation is unavailable. Ask your company administrator for a new invitation.')
        if (!invite || invite.expiresAt <= now || staffAuth.isConfigured(invite.username)) throw unavailable()

        const account = repo.managedStaff(invite.username)
        if (invite.activatedAt !== null) {
          if (!account || !matchesManagedPassword(account, password)) throw unavailable()
          return { username: invite.username }
        }
        if (account || !canUseQueues(invite.companyId, JSON.parse(invite.queueIds))) throw unavailable()
        repo.insertManagedStaff(invite, prepareManagedPassword(password), now)
        repo.activateInvitation(keyHash, now)
        return { username: invite.username }
      })
    }
  }
}
