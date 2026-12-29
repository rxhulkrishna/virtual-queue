import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'

const SESSION_SECONDS = 8 * 3600
const digest = value => createHash('sha256').update(value).digest('hex')
const derive = (salt, password) => scryptSync(password, salt, 32)
const identity = ({ username, role, companyId }) => ({ username, role, companyId })

export function setPassword(repo, username, password) {
  const salt = randomBytes(16).toString('hex')
  repo.setCredential(username, salt, derive(salt, password))
}

export function importPilot(repo, pilot) {
  if (repo.installed()) return false
  repo.provision(pilot.queues)
  for (const { username, password, queues } of pilot.staff) {
    const companies = new Set(queues.map(id => repo.queue(id).companyId))
    repo.addAccount(username, 'staff', companies.size === 1 ? [...companies][0] : null)
    repo.assignQueues(username, queues)
    setPassword(repo, username, password)
  }
  repo.markInstalled('pilot')
  return true
}

export function issueSetup(repo, username) {
  const token = randomBytes(32).toString('hex')
  repo.issueSetup(username, digest(token), repo.now() + 86400)
  return token
}

export function createStaffAuth(repo, { staffKey }) {
  const demoKeyHash = staffKey && digest(staffKey)
  const dummy = randomBytes(32)

  return {
    setup(token, password) {
      return repo.write(() => {
        const account = repo.pendingSetup(digest(token))
        if (!account) return null
        setPassword(repo, account.username, password)
        return account
      })
    },
    login(username, password) {
      const account = repo.account(username)
      const actual = derive(account?.salt ?? dummy, password)
      if (!timingSafeEqual(actual, account?.verifier ?? dummy) || !account?.verifier || account.disabled) return null

      return repo.write(() => {
        const current = repo.account(username)
        if (current.disabled || current.salt !== account.salt) return null
        const token = randomBytes(32).toString('hex')
        const now = repo.now()
        const expiresAt = now + SESSION_SECONDS
        repo.startSession(digest(token), username, digest(actual), expiresAt, now)
        return { ...identity(current), token, expiresAt, queues: repo.allowedQueues(current) }
      })
    },
    identify(header, { allowDemo = true } = {}) {
      if (!header?.startsWith('Bearer ')) return null
      const tokenHash = digest(header.slice(7))
      if (allowDemo && demoKeyHash && timingSafeEqual(Buffer.from(tokenHash), Buffer.from(demoKeyHash)) && repo.queue('main')) {
        return { legacy: true, role: 'staff', companyId: 'demo-company', queues: ['main'] }
      }
      if (!/^Bearer [a-f0-9]{64}$/.test(header)) return null
      return repo.read(() => {
        const session = repo.session(tokenHash)
        if (!session || session.expiresAt <= repo.now()) return null
        const account = repo.account(session.username)
        if (!account?.verifier || account.disabled || digest(account.verifier) !== session.credentialStamp) return null
        return { ...identity(account), tokenHash, expiresAt: session.expiresAt, queues: repo.allowedQueues(account) }
      })
    },
    logout(session) {
      if (session.tokenHash) repo.write(() => repo.endSession(session.tokenHash))
    },
    rateLimitDelay(bucket, seconds, limit) {
      return repo.write(() => repo.useRateLimit(digest(bucket), repo.now(), seconds, limit))
    }
  }
}
