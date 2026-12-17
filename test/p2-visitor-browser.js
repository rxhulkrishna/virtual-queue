import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { chromium } from 'playwright'
import webPush from 'web-push'
import { fixture } from './fixture.js'

const vapid = webPush.generateVAPIDKeys()
const f = await fixture({ VAPID_SUBJECT: 'mailto:alerts@example.test',
  VAPID_PUBLIC_KEY: vapid.publicKey, VAPID_PRIVATE_KEY: vapid.privateKey,
  QUEUE_PILOT_CONFIG: JSON.stringify({ queues: [{
  id: 'main', company: 'demo-company', location: 'demo-location', locationLabel: 'Library',
  label: 'Member services', geofence: { latitude: 12, longitude: 77, radiusMeters: 200 },
  counters: [{ id: 'counter-1', label: 'Counter 1' }]
}], staff: [] }) })
const browser = await chromium.launch()

try {
  const url = await f.start()
  const staff = await browser.newPage()
  const visitor = await browser.newPage({ viewport: { width: 390, height: 844 } })
  const board = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const errors = []
  for (const page of [staff, visitor, board]) {
    page.setDefaultTimeout(10000)
    page.on('pageerror', error => errors.push(error.message))
  }
  await visitor.addInitScript(() => {
    Object.defineProperty(navigator.geolocation, 'getCurrentPosition', { value: (accept, deny) => {
      if (!window.locationAllowed) return deny({ code: 1 })
      accept({ coords: { latitude: 12, longitude: 77, accuracy: 15 } })
    } })
    window.callNotifications = []
    Object.defineProperty(window, 'PushManager', { value: undefined })
    window.Notification = class {
      static async requestPermission() { return 'granted' }
      constructor(title, options) { window.callNotifications.push({ title, body: options.body }) }
      close() {}
    }
  })
  await visitor.goto(url)
  await visitor.locator('#joinLocationHint').waitFor()
  await visitor.click('#join')
  await visitor.getByText(/Allow location access or ask staff/).waitFor()
  assert.equal(await visitor.evaluate(() => localStorage.getItem('pendingTicket')), null)

  await board.goto(url + '/display')
  await board.getByText('No tickets called yet.').waitFor()
  await board.locator('#displayQr canvas').waitFor()
  for (const width of [1440, 760, 390, 320]) {
    await board.setViewportSize({ width, height: 900 })
    assert.equal(await board.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  }
  if (process.env.PREVIEW) await board.screenshot({ path: '/tmp/vq-p2-lobby-mobile.png', animations: 'disabled' })

  await visitor.evaluate(() => { window.locationAllowed = true })
  await visitor.route('**/api/join', async route => {
    assert.equal(route.request().postDataJSON().location.accuracy, 15)
    const response = await route.fetch()
    assert.equal(response.status(), 200)
    await route.abort()
  }, { times: 1 })
  await visitor.click('#join')
  await visitor.getByRole('button', { name: 'Retry joining' }).waitFor()
  await visitor.evaluate(() => { window.locationAllowed = false })
  await visitor.click('#join')
  await visitor.waitForURL('**/ticket#*')
  await visitor.getByText('0 ahead of you', { exact: true }).waitFor()
  assert.equal(await visitor.locator('#ticketEstimate').isVisible(), false)
  await visitor.click('#toggleCallAlerts')
  await visitor.getByText('Call alerts are on for this open tab.').waitFor()
  await visitor.click('#toggleCallAlerts')
  await visitor.getByText('Call alerts are off.').waitFor()
  await visitor.click('#toggleCallAlerts')
  await visitor.getByText('Call alerts are on for this open tab.').waitFor()

  await staff.goto(url + '/staff')
  await staff.fill('#key', f.key)
  await staff.getByRole('button', { name: 'Sign in' }).click()
  await staff.locator('#call:enabled').click()
  await board.locator('#displayCalls').getByText('A001', { exact: true }).waitFor()
  await visitor.getByText('You’ve been called').waitFor()
  assert.deepEqual(await visitor.evaluate(() => window.callNotifications), [
    { title: 'It’s your turn', body: 'Open your queue ticket for directions.' }
  ])
  assert.equal(await board.locator('a[href*="/ticket"]').count(), 0)
  await board.setViewportSize({ width: 1440, height: 900 })
  if (process.env.PREVIEW) await board.screenshot({ path: '/tmp/vq-p2-lobby.png', animations: 'disabled' })

  const pushVisitor = await browser.newPage()
  const pushKey = randomBytes(32).toString('hex')
  const subscription = { endpoint: 'https://fcm.googleapis.com/fcm/send/synthetic-browser-endpoint',
    expirationTime: null, keys: { p256dh: webPush.generateVAPIDKeys().publicKey, auth: randomBytes(16).toString('base64url') } }
  await pushVisitor.addInitScript(data => {
    const pushManager = { getSubscription: async () => null, subscribe: async options => {
      if (!options.userVisibleOnly || options.applicationServerKey.length !== 65) throw Error('Invalid setup')
      return { toJSON: () => data }
    } }
    const serviceWorker = { register: async () => {}, ready: Promise.resolve({ pushManager }) }
    Object.defineProperty(navigator, 'serviceWorker', { value: serviceWorker })
  }, subscription)
  const join = await pushVisitor.request.post(url + '/api/join', { data: {
    key: pushKey, location: { latitude: 12, longitude: 77, accuracy: 15 }
  } })
  assert.equal(join.status(), 200)
  await pushVisitor.goto(url + '/ticket#' + pushKey)
  await pushVisitor.getByText(/even after you close this tab/).waitFor()
  await pushVisitor.getByRole('button', { name: 'Turn on call alerts' }).click()
  await pushVisitor.getByRole('button', { name: 'Turn off call alerts' }).waitFor()
  await pushVisitor.reload()
  await pushVisitor.getByRole('button', { name: 'Turn off call alerts' }).click()
  await pushVisitor.getByText('Call alerts are off.').waitFor()
  const worker = await pushVisitor.request.get(url + '/call-alerts-sw.js')
  assert.equal(worker.status(), 200)
  assert.match(worker.headers()['content-type'], /text\/javascript/)

  assert.deepEqual(errors, [])
  console.log('Passed: geofence fallback, read-only join recovery, lobby sizing, in-tab alert, and simulated Web Push opt-in and opt-out')
} finally {
  await browser.close()
  await f.close()
}
