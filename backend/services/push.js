import { createECDH, ECDH } from 'node:crypto'
import webPush from 'web-push'

const CURVE = 'prime256v1'
const SUBSCRIPTION_SECONDS = 7 * 86400
const PROVIDERS = new Map([
  ['https://fcm.googleapis.com', /^\/fcm\/send\/[A-Za-z0-9_:-]+$/],
  ['https://updates.push.services.mozilla.com', /^\/wpush\/v2\/[A-Za-z0-9_-]+$/],
  ['https://web.push.apple.com', /^\/[A-Za-z0-9_-]+$/]
])
const MESSAGE = JSON.stringify({
  title: 'Virtual Queue', body: 'Your turn has been called. Open your private ticket to check where to go.'
})

function decode(value, bytes) {
  if (typeof value !== 'string' || value.length !== Math.ceil(bytes * 4 / 3) || !/^[\w-]+$/.test(value)) {
    return null
  }
  const decoded = Buffer.from(value, 'base64url')
  return decoded.length === bytes && decoded.toString('base64url') === value ? decoded : null
}

export function loadVapid(env) {
  const { VAPID_SUBJECT: subject, VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: privateKey } = env
  if (!subject && !publicKey && !privateKey) return null
  try {
    const address = new URL(subject)
    const allowed = !/\s/.test(subject) && (address.protocol === 'https:' ||
      (address.protocol === 'mailto:' && address.pathname.includes('@')))
    const publicBytes = decode(publicKey, 65)
    const privateBytes = decode(privateKey, 32)
    const ecdh = createECDH(CURVE)
    ecdh.setPrivateKey(privateBytes)
    if (allowed && publicBytes && ecdh.getPublicKey().equals(publicBytes)) return { subject, publicKey, privateKey }
  } catch {
    // The configuration error below omits the configured values.
  }
  throw Error('Set a VAPID contact and a matching public and private key pair for call alerts')
}

function allowedEndpoint(endpoint) {
  if (typeof endpoint !== 'string' || endpoint.length > 512) return false
  try {
    const url = new URL(endpoint)
    return endpoint === url.origin + url.pathname && PROVIDERS.get(url.origin)?.test(url.pathname)
  } catch {
    return false
  }
}

export class InvalidPushSubscription extends Error {}

export function readPushSubscription(value, now) {
  const endpoint = value?.endpoint
  const { p256dh, auth } = value?.keys ?? {}
  const publicBytes = decode(p256dh, 65)
  const expiry = value?.expirationTime
  if (allowedEndpoint(endpoint) && publicBytes?.[0] === 4 && decode(auth, 16) &&
      (expiry == null || (Number.isSafeInteger(expiry) && expiry >= (now + 1) * 1000))) {
    try {
      ECDH.convertKey(publicBytes, CURVE)
      const expiresAt = Math.min(now + SUBSCRIPTION_SECONDS, expiry == null ? Infinity : Math.floor(expiry / 1000))
      return { endpoint, p256dh, auth, expiresAt }
    } catch {
      // Invalid curve point.
    }
  }
  throw new InvalidPushSubscription('This browser could not register call alerts.')
}

async function sendPush(vapid, job, ttl) {
  if (!allowedEndpoint(job.endpoint)) return 410
  const subscription = { endpoint: job.endpoint, keys: { p256dh: job.p256dh, auth: job.auth } }
  const request = webPush.generateRequestDetails(subscription, MESSAGE, {
    vapidDetails: vapid, TTL: ttl, urgency: 'high', topic: 'queue-call'
  })
  const response = await fetch(request.endpoint, {
    method: request.method, headers: request.headers, body: request.body,
    redirect: 'error', signal: AbortSignal.timeout(5000)
  })
  await response.body?.cancel()
  return response.status
}

export async function deliverCallAlerts(repo, vapid, send = sendPush) {
  const now = repo.now()
  if (!repo.hasPendingPush(now)) return
  const jobs = repo.write(() => repo.claimPush(now))
  await Promise.all(jobs.map(async job => {
    const ttl = Math.min(60, job.sendBy - now)
    const status = await Promise.resolve().then(() => send(vapid, job, ttl)).catch(() => 503)
    repo.write(() => {
      if ([400, 403, 404, 410].includes(status)) return repo.removeFailedPush(job)
      const retry = job.attempts < 3 && (status === 429 || status >= 500)
      const next = repo.now() + 5 * job.attempts
      repo.finishPush(job, retry && next < job.sendBy ? next : null)
    })
  }))
}
