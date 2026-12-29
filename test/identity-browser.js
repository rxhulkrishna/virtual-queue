import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { chromium } from 'playwright'
import { fixture } from './fixture.js'

const pass = randomBytes(20).toString('hex')
const next = randomBytes(20).toString('hex')
const pilot = {
  queues: [{ id: 'sales', company: 'north', location: 'central', locationLabel: 'Central Branch',
    label: 'Sales', counters: [{ id: 'desk', label: 'Counter 1' }] }],
  staff: [{ username: 'clerk', password: pass, queues: ['sales'] }]
}
const app = await fixture({ STAFF_KEY: '', QUEUE_PILOT_CONFIG: JSON.stringify(pilot) })
const browser = await chromium.launch()
const errors = []
try {
  const url = await app.start()
  const first = await browser.newPage()
  const other = await browser.newPage()
  for (const page of [first, other]) {
    page.setDefaultTimeout(8000)
    page.on('pageerror', error => errors.push(error.message))
  }
  async function signIn(page, password) {
    await page.goto(url + '/staff')
    await page.fill('#username', 'clerk')
    await page.fill('#key', password)
    const reveal = page.locator('#login [aria-controls=key]')
    assert.equal(await page.getAttribute('#key', 'type'), 'password')
    assert.equal(await reveal.getAttribute('aria-label'), 'Show password')
    const maskedIcon = await reveal.locator('svg path').getAttribute('d')
    await reveal.press('Space')
    assert.equal(await page.getAttribute('#key', 'type'), 'text')
    assert.equal(await reveal.getAttribute('aria-label'), 'Hide password')
    assert.notEqual(await reveal.locator('svg path').getAttribute('d'), maskedIcon)
    assert.ok(await reveal.evaluate(button => button === document.activeElement))
    await reveal.press('Enter')
    assert.equal(await page.getAttribute('#key', 'type'), 'password')
    assert.equal(await reveal.getAttribute('aria-label'), 'Show password')
    await reveal.click()
    await page.click('#login button[type=submit]')
    await page.locator('#desk').waitFor()
    assert.equal(await page.getAttribute('#key', 'type'), 'password')
    assert.equal(await page.inputValue('#key'), '')
    assert.ok(await page.locator('#forgotStaff').isHidden())
  }
  async function openAccount() {
    await first.click('#profile')
    await first.click('#manageProfile')
    await first.locator('#personalName').waitFor()
  }
  for (const route of ['/staff', '/admin']) {
    await first.goto(url + route)
    await first.click(route === '/staff' ? '#forgotStaff' : '#forgotProduct')
    assert.ok(await first.locator('#recoveryEmail:invalid').isVisible())
    await first.locator('#recoveryHint').getByText(/registered inbox/).waitFor()
    await first.fill('#recoveryEmail', 'email@example.com')
    await first.click('#sendRecovery')
    await first.locator('#recoveryNotice').getByText(/Email recovery is unavailable/).waitFor()
  }
  await signIn(first, pass)
  await signIn(other, pass)
  await openAccount()
  assert.ok(await first.locator('#personalEmail:invalid').isVisible())
  await first.fill('#personalName', '   ')
  assert.ok(await first.locator('#personalName:invalid').isVisible())
  await first.fill('#personalName', 'Sam Taylor')
  await first.fill('#personalEmail', 'sam@example.com')
  await first.fill('#profilePassword', pass)
  await first.click('#savePersonal')
  await first.locator('#personalNotice').getByText(/updated/).waitFor()
  await first.click('#showSessions')
  assert.equal(await first.locator('#sessionRows p').count(), 2)
  assert.equal(await first.locator('#sessionRows p').filter({ hasText: /This session/ }).count(), 1)
  await first.click('#showPassword')
  await first.fill('#oldPassword', pass)
  await first.fill('#changedPassword', next)
  await first.fill('#changedConfirm', pass)
  await first.click('#savePassword')
  await first.locator('#personalNotice').getByText(/don’t match/).waitFor()
  await first.fill('#changedConfirm', next)
  await first.click('#savePassword')
  await first.locator('#login').waitFor()
  await other.reload()
  await other.locator('#login').waitFor()
  await signIn(first, next)
  await signIn(other, next)
  await openAccount()
  assert.equal(await first.inputValue('#personalName'), 'Sam Taylor')
  assert.equal(await first.inputValue('#personalEmail'), 'sam@example.com')
  await first.click('#showSessions')
  await first.click('#endSessions')
  await first.click('#confirmAction')
  await first.locator('#login').waitFor()
  await other.reload()
  await other.locator('#login').waitFor()
  assert.deepEqual(errors, [])
  console.log('Passed: recovery fallback, profile edits, password changes and sign-out across devices')
} finally {
  await browser.close()
  await app.close()
}
