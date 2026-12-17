import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'

const SESSION_SECONDS = 8 * 3600
const digest = value => createHash('sha256').update(value).digest('hex')
const derive = (username, password) => scryptSync(password, 'virtual-queue-staff:' + username, 32)
const deriveManaged = (salt, password) => scryptSync(password, Buffer.from(salt, 'hex'), 32)

export function prepareManagedPassword(password) {
  const salt = randomBytes(16).toString('hex')
  return { salt, verifier: deriveManaged(salt, password).toString('hex') }
}

export function matchesManagedPassword({ salt, verifier }, password) {
  return timingSafeEqual(deriveManaged(salt, password), Buffer.from(verifier, 'hex'))
}

export function createStaffAuth(repo, { staff, staffKey }) {
  const users = new Map(staff.map(({ username, password, queues, adminCompany }) => {
    if (repo.managedStaff(username)) throw Error('A configured username conflicts with an activated staff invitation')
    const verifier = derive(username, password)
    return [username, { verifier, stamp: digest(verifier), queues: [...new Set(queues)], adminCompany }]
  }))
  const demoKeyHash = staffKey && digest(staffKey)
  const dummy = randomBytes(32)

  function accountFor(username) {
    const configured = users.get(username)
    if (configured?.adminCompany) {
      return { ...configured, queues: repo.companyQueueIds(configured.adminCompany) }
    }
    if (configured) return configured

    const account = repo.managedStaff(username)
    if (!account) return null
    const companyQueues = new Set(repo.companyQueueIds(account.companyId))
    const verifier = Buffer.from(account.verifier, 'hex')
    return { salt: account.salt, verifier, stamp: digest(verifier),
      queues: JSON.parse(account.queueIds).filter(id => companyQueues.has(id)) }
  }

  return {
    isConfigured: username => users.has(username),
    login(username, password) {
      const account = repo.read(() => accountFor(username))
      const actual = account?.salt ? deriveManaged(account.salt, password) : derive(username, password)
      if (!timingSafeEqual(actual, account?.verifier ?? dummy) || !account) return null

      const token = randomBytes(32).toString('hex')
      const now = repo.now()
      const expiresAt = now + SESSION_SECONDS
      repo.write(() => repo.startSession(digest(token), username, account.stamp, expiresAt, now))
      return { token, expiresAt, queues: account.queues, adminCompany: account.adminCompany }
    },
    identify(header) {
      if (!header?.startsWith('Bearer ')) return null
      const tokenHash = digest(header.slice(7))
      if (demoKeyHash && timingSafeEqual(Buffer.from(tokenHash), Buffer.from(demoKeyHash)) && repo.queue('main')) {
        return { legacy: true, username: 'local-demo', queues: ['main'] }
      }
      if (!/^Bearer [a-f0-9]{64}$/.test(header)) return null
      return repo.read(() => {
        const session = repo.session(tokenHash)
        if (!session || session.expiresAt <= repo.now()) return null
        const account = accountFor(session.username)
        if (!account || account.stamp !== session.credentialStamp) return null
        return { tokenHash, username: session.username, queues: account.queues, adminCompany: account.adminCompany }
      })
    },
    logout(session) {
      if (session.tokenHash) repo.write(() => repo.endSession(session.tokenHash))
    },
    allowed(bucket, seconds, limit) {
      return repo.write(() => repo.useRateLimit(digest(bucket), repo.now(), seconds, limit))
    }
  }
}
