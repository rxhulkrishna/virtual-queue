import { fail } from '../http/errors.js'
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

export function issueReset(repo, username, channel) {
  const token = randomBytes(32).toString('hex')
  repo.saveReset(username, channel, digest(token))
  return token
}

export function saveDetails(repo, account, changes) {
  const updated = { ...account, ...changes }
  if (updated.email && updated.email !== account.email && repo.byEmail(updated.email)) {
    fail(400, 'That email address is unavailable. Choose another.')
  }
  repo.changeDetails(account.username, updated)
}

export function createStaffAuth(repo, { staffKey, mailer }) {
  const demoKeyHash = staffKey && digest(staffKey)
  const dummy = randomBytes(32)

  return {
    setup(token, password) {
      return repo.write(() => {
        const hash = digest(token)
        const reset = repo.pendingReset(hash)
        const account = reset || repo.pendingSetup(hash)
        if (!account || repo.suspended(account.companyId)) return null
        setPassword(repo, account.username, password)
        repo.audit(account.username, reset ? 'Reset password' : 'Activated account', account.username, account.companyId)
        return account
      })
    },
    forgot(email) {
      if (!mailer.enabled) return { mailEnabled: false }
      const link = repo.write(() => {
        const account = repo.byEmail(email)
        if (!account?.verifier || account.disabled || repo.suspended(account.companyId)) return
        const token = issueReset(repo, account.username, 'email')
        repo.audit('Account recovery', 'Requested email reset', account.username, account.companyId)
        return { account: { email: account.email, username: account.username }, token }
      })
      if (link) void mailer.deliver(link.account, link.token, true)
      return { mailEnabled: true }
    },
    manage(session, { action, currentPassword, password, details }) {
      const { username, companyId, tokenHash } = session
      const transaction = action ? repo.write : repo.read
      return transaction(() => {
        const account = repo.account(username)
        if (!repo.session(tokenHash) || account.disabled || repo.suspended(companyId)) fail(401, 'Sign in again.')
        if (action === 'logoutAll') {
          repo.revoke(username)
          repo.audit(username, 'Signed out all sessions', username, companyId)
          return { signedOut: true }
        }
        if (action) {
          if (!timingSafeEqual(derive(account.salt, currentPassword), account.verifier)) {
            fail(400, 'Your current password is incorrect.')
          }
          if (action === 'password') {
            if (password === currentPassword) fail(400, 'Choose a new password.')
            setPassword(repo, username, password)
            repo.audit(username, 'Changed password', username, companyId)
            return { signedOut: true }
          }
          saveDetails(repo, account, details)
          repo.audit(username, 'Updated profile', username, companyId)
        }
        const { fullName, email, employeeId } = repo.account(username)
        return { ...identity(account), fullName, email, employeeId, mailEnabled: mailer.enabled,
          sessions: repo.activeSessions(username, tokenHash), lastLoginAt: repo.lastLogin(username) }
      })
    },
    audit(session) {
      if (!['admin','product'].includes(session.role)) fail(403, 'Administrator access is required.')
      return repo.read(() => ({ events: repo.auditEvents(session.companyId) }))
    },
    login(username, password) {
      const account = repo.account(username)
      const actual = derive(account?.salt ?? dummy, password)
      if (!timingSafeEqual(actual, account?.verifier ?? dummy) || !account?.verifier || account.disabled) return null

      return repo.write(() => {
        const current = repo.account(username)
        if (current.disabled || repo.suspended(current.companyId) || current.salt !== account.salt) return null
        const token = randomBytes(32).toString('hex')
        const now = repo.now()
        const expiresAt = now + SESSION_SECONDS
        repo.startSession(digest(token), username, digest(actual), expiresAt, now)
        repo.audit(username, 'Signed in', username, current.companyId)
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
        if (!account?.verifier || account.disabled || repo.suspended(account.companyId) || digest(account.verifier) !== session.credentialStamp) return null
        return { ...identity(account), tokenHash, expiresAt: session.expiresAt, queues: repo.allowedQueues(account) }
      })
    },
    logout(session) {
      if (session.tokenHash) repo.write(() => {
        repo.endSession(session.tokenHash)
        repo.audit(session.username, 'Signed out', session.username, session.companyId)
      })
    },
    rateLimitDelay(bucket, seconds, limit) {
      return repo.write(() => repo.useRateLimit(digest(bucket), repo.now(), seconds, limit))
    }
  }
}
