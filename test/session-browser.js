import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { chromium } from 'playwright'
import { fixture } from './fixture.js'

const password = randomBytes(24).toString('hex')
const f = await fixture({ QUEUE_PILOT_CONFIG: JSON.stringify({
  queues: [{ id: 'main', label: 'General', company: 'demo-company', location: 'demo-location',
    locationLabel: 'Main', counters: [{ id: 'counter-1', label: 'Counter 1' }] }],
  staff: [{ username: 'operator', password, queues: ['main'] }]
}) })
const browser = await chromium.launch()
try {
  const url = await f.start()
  const context = await browser.newContext()
  const page = await context.newPage()
  await page.goto(url + '/staff')
  async function login() {
    await page.fill('#username', 'operator')
    await page.fill('#key', password)
    await page.click('#login button[type=submit]')
    await page.locator('#desk').waitFor()
  }
  await login()
  const cookies = await context.cookies(url + '/api/staff/profile')
  const session = cookies.find(cookie => cookie.httpOnly)
  assert.ok(session)
  assert.equal(session.sameSite, 'Strict')
  const storage = await page.evaluate(() => ({
    cookie: document.cookie, local: JSON.stringify(localStorage), session: JSON.stringify(sessionStorage)
  }))
  for (const value of Object.values(storage)) {
    assert.ok(!value.includes(session.value))
    assert.ok(!value.includes(password))
  }
  await page.click('#add')
  await page.locator('#shareDialog').waitFor()
  await page.reload()
  await page.locator('#desk').waitFor()
  await page.locator('#accountName').getByText('operator', { exact: true }).waitFor({ state: 'attached' })
  await page.locator('#call').getByText(/A001/).waitFor()

  const second = await context.newPage()
  await second.goto(url + '/staff')
  await second.locator('#desk').waitFor()
  await second.locator('#liveStatus').getByText('Connected').waitFor()
  await page.route('**/api/staff/logout', route => route.abort(), { times: 1 })
  const signOut = async () => {
    await page.click('#profile')
    await page.click('#out')
  }
  await signOut()
  await page.getByText('Could not sign out. Check your connection and try again.').waitFor()
  assert.ok(await page.locator('#desk').isVisible())
  await signOut()
  await page.locator('#login').waitFor()
  await second.locator('#login').waitFor()
  assert.ok(!(await context.cookies(url + '/api/staff/profile')).some(cookie => cookie.name === session.name))
  await page.reload()
  await page.locator('#login button[type=submit]:enabled').waitFor()

  await login()
  const db = new DatabaseSync(f.database)
  try { db.exec('UPDATE staff_sessions SET expiresAt = unixepoch() - 1') } finally { db.close() }
  await page.reload()
  await page.locator('#login button[type=submit]:enabled').waitFor()
  assert.ok(!(await page.locator('#desk').isVisible()))
  console.log('Passed: staff refresh, no script-visible credential, logout retry, sign-out across tabs and expired session')
} finally {
  await browser.close()
  await f.close()
}
