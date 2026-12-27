import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'

const SESSION_SECONDS = 8 * 3600
const digest = value => createHash('sha256').update(value).digest('hex')
const derive = (username, password) => scryptSync(password, 'virtual-queue-staff:' + username, 32)

export function createStaffAuth(repo, { staff, staffKey }) {
  const users = new Map(staff.map(({ username, password, queues }) => {
    const verifier = derive(username, password)
    return [username, { verifier, stamp: digest(verifier), queues: [...new Set(queues)] }]
  }))
  const demoKeyHash = staffKey && digest(staffKey)
  const dummy = randomBytes(32)

  return {
    login(username, password) {
      const account = users.get(username)
      const actual = derive(username, password)
      if (!timingSafeEqual(actual, account?.verifier ?? dummy) || !account) return null

      const token = randomBytes(32).toString('hex')
      const now = repo.now()
      const expiresAt = now + SESSION_SECONDS
      repo.write(() => repo.startSession(digest(token), username, account.stamp, expiresAt, now))
      return { token, expiresAt, queues: account.queues }
    },
    identify(header, { allowDemo = true } = {}) {
      if (!header?.startsWith('Bearer ')) return null
      const tokenHash = digest(header.slice(7))
      if (allowDemo && demoKeyHash && timingSafeEqual(Buffer.from(tokenHash), Buffer.from(demoKeyHash)) && repo.queue('main')) {
        return { legacy: true, queues: ['main'] }
      }
      if (!/^Bearer [a-f0-9]{64}$/.test(header)) return null
      return repo.read(() => {
        const session = repo.session(tokenHash)
        if (!session || session.expiresAt <= repo.now()) return null
        const account = users.get(session.username)
        if (!account || account.stamp !== session.credentialStamp) return null
        return { tokenHash, expiresAt: session.expiresAt, username: session.username, queues: account.queues }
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
