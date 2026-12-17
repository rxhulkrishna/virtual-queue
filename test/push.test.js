import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import test from 'node:test'
import webPush from 'web-push'
import { createRouter } from '../backend/http/routes.js'
import { openRepository } from '../backend/repositories/tickets.js'
import { deliverCallAlerts, loadVapid } from '../backend/services/push.js'
import { createQueue } from '../backend/services/queue.js'
import { createStaffAuth } from '../backend/services/staff-auth.js'

const token = () => randomBytes(32).toString('hex')
const vapidKeys = webPush.generateVAPIDKeys()
const browserKeys = webPush.generateVAPIDKeys()
const vapid = { subject: 'mailto:alerts@example.test', ...vapidKeys }
const subscription = {
  endpoint: 'https://fcm.googleapis.com/fcm/send/synthetic-browser-endpoint',
  expirationTime: null,
  keys: { p256dh: browserKeys.publicKey, auth: randomBytes(16).toString('base64url') }
}

test('a private subscription schedules an encrypted call alert and remains opt-in', async t => {
  const repo = openRepository(':memory:')
  t.after(() => repo.close())
  const queue = createQueue(repo, 180, new Map(), vapid.publicKey)
  const router = createRouter(queue, createStaffAuth(repo, { staff: [] }))
  const key = token()
  const { id, pushPublicKey } = queue.join(key)
  assert.equal(pushPublicKey, vapid.publicKey)
  assert.equal(queue.recover(key).pushSubscribed, false)
  assert.equal(createQueue(repo).recover(key).pushPublicKey, null)

  assert.throws(() => router('/api/ticket/push', { key: token(), subscription }), { status: 404 })
  for (const endpoint of [
    'http://fcm.googleapis.com/fcm/send/synthetic-browser-endpoint',
    'https://example.test/fcm/send/synthetic-browser-endpoint',
    'https://fcm.googleapis.com/fcm/send/synthetic-browser-endpoint?extra=1'
  ]) {
    assert.throws(() => router('/api/ticket/push', { key, subscription: { ...subscription, endpoint } }), { status: 400 })
  }
  assert.deepEqual(router('/api/ticket/push', { key, subscription }), { pushSubscribed: true })
  assert.equal(queue.recover(key).pushSubscribed, true)
  assert.equal(repo.hasPendingPush(repo.now()), false)

  const callKey = token()
  queue.call(id, 'main', 'counter-1', callKey)
  const fetchStub = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 201 }))
  await deliverCallAlerts(repo, vapid)
  assert.equal(fetchStub.mock.callCount(), 1)
  const [endpoint, request] = fetchStub.mock.calls[0].arguments
  assert.equal(endpoint, subscription.endpoint)
  assert.equal(request.method, 'POST')
  assert.equal(request.redirect, 'error')
  assert.ok(Number(request.headers.TTL) <= 60)
  assert.equal(request.headers['Content-Encoding'], 'aes128gcm')
  assert.equal(request.body.includes(Buffer.from(key)), false)
  assert.equal(repo.hasPendingPush(repo.now()), false)
  queue.call(id, 'main', 'counter-1', callKey)
  await deliverCallAlerts(repo, vapid)
  assert.equal(fetchStub.mock.callCount(), 1)

  queue.transition(id, 'recall')
  assert.equal(repo.hasPendingPush(repo.now()), true)
  assert.deepEqual(router('/api/ticket/push', { key, subscription: null }), { pushSubscribed: false })
  await deliverCallAlerts(repo, vapid)
  assert.equal(fetchStub.mock.callCount(), 1)
  assert.equal(queue.recover(key).pushSubscribed, false)
})

test('temporary provider responses retry and permanent expiry removes the subscription', async t => {
  const repo = openRepository(':memory:')
  t.after(() => repo.close())
  let clock = repo.now()
  repo.now = () => clock
  const queue = createQueue(repo, 180, new Map(), vapid.publicKey)
  const key = token()
  const { id } = queue.join(key)
  queue.setPushSubscription(key, subscription)
  queue.call(id)
  await deliverCallAlerts(repo, vapid, async () => 503)
  assert.equal(repo.hasPendingPush(repo.now()), false)
  clock += 5
  assert.equal(repo.hasPendingPush(repo.now()), true)
  await deliverCallAlerts(repo, vapid, async () => 410)
  assert.equal(queue.recover(key).pushSubscribed, false)

  queue.setPushSubscription(key, subscription)
  queue.transition(id, 'arrive')
  assert.equal(repo.hasPushSubscription(id, clock), false)
  assert.equal(repo.hasPendingPush(clock), false)
  assert.equal(loadVapid({}), null)
  assert.throws(() => loadVapid({ VAPID_SUBJECT: vapid.subject }), /matching public and private key/)
  assert.deepEqual(loadVapid({
    VAPID_SUBJECT: vapid.subject, VAPID_PUBLIC_KEY: vapid.publicKey, VAPID_PRIVATE_KEY: vapid.privateKey
  }), vapid)
})
