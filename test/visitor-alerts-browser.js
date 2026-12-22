import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { fixture } from './fixture.js'

const app = await fixture({ RETURN_WINDOW_SECONDS: '34' })
const browser = await chromium.launch()
try {
  const url = await app.start()
  const errors = []
  const messages = []
  const context = await browser.newContext({ viewport: { width: 320, height: 780 } })
  context.on('page', page => page.on('pageerror', error => errors.push(error.message)))
  context.setDefaultTimeout(9000)
  await context.exposeFunction('recordAlert', (title, options) => messages.push({ title, ...options }))
  await context.addInitScript(() => {
    if (location.protocol !== 'http:') return
    window.Notification = class {
      static permission = localStorage.getItem('testPermission') || 'default'
      static async requestPermission() {
        localStorage.setItem('testPermission', 'granted')
        return this.permission = 'granted'
      }
      constructor(...args) { window.recordAlert(...args) }
      close() {}
    }
    navigator.vibrate = () => { window.vibrated = true }
  })
  const staff = await browser.newPage()
  staff.setDefaultTimeout(9000)
  await staff.goto(url + '/staff')
  await staff.fill('#key', app.key)
  await staff.press('#key', 'Enter')
  await staff.click('#add')
  await staff.click('#shareDialog [data-close]')
  const visitor = await context.newPage()
  await visitor.goto(url)
  await visitor.click('#join')
  await visitor.getByText('1 ahead of you', { exact: true }).waitFor()
  await visitor.getByText('Ticket alerts Off').click()
  assert.equal(await visitor.evaluate(() => Notification.permission), 'default')
  await visitor.check('#visitorNotify')
  await visitor.check('#visitorSound')
  await visitor.check('#visitorVibrate')
  assert.ok(await visitor.evaluate(() => window.vibrated))
  assert.ok(await visitor.locator('#ticketAlertDialog').evaluate(el => el.scrollWidth <= el.clientWidth))
  if (process.env.PREVIEW) await visitor.screenshot({ path: '/tmp/vq-alert-dialog.png' })
  await visitor.click('#ticketAlertDialog .primary')
  await visitor.getByText('Ticket alerts On').waitFor()
  if (process.env.PREVIEW) await visitor.screenshot({ path: '/tmp/vq-ticket-alerts.png' })
  await visitor.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: true, configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  async function expectAlert(count, pattern) {
    for (let i = 0; i < 80 && messages.length < count; i++) await visitor.waitForTimeout(100)
    assert.equal(messages.length, count)
    const message = messages.at(-1)
    assert.equal(message.title, 'Ticket A002')
    assert.match(message.body, pattern)
    assert.doesNotMatch(JSON.stringify(message), /\d{8}|ticket#/)
  }
  await staff.click('#call')
  await expectAlert(1, /next/)
  const duplicate = await context.newPage()
  await duplicate.goto(visitor.url())
  await duplicate.getByText('Ticket alerts On').waitFor()
  await staff.click('#arrive')
  await staff.click('#complete')
  await staff.click('#call')
  await expectAlert(2, /your turn.*Counter 1/)
  await visitor.reload()
  await visitor.getByText('Ticket alerts On').waitFor()
  await visitor.locator('#arrivalQr canvas').waitFor()
  await context.setOffline(true)
  await context.setOffline(false)
  await visitor.locator('#liveStatus').getByText('Connected').waitFor()
  await expectAlert(3, /ends soon/)
  await staff.click('#counterMenu')
  await staff.click('#recall')
  await expectAlert(4, /again.*Counter 1/)
  await staff.click('#counterMenu')
  await staff.click('#transferTicket')
  await staff.click('#transferChoices [data-choice="counter-2"]')
  await staff.click('#confirmAction')
  await expectAlert(5, /changed.*Counter 2/)
  await visitor.click('#ticketAlerts')
  await visitor.uncheck('#visitorSound')
  await visitor.uncheck('#visitorVibrate')
  await visitor.uncheck('#visitorNotify')
  await visitor.click('#ticketAlertDialog .primary')
  await duplicate.getByText('Ticket alerts Off').waitFor()
  await visitor.evaluate(() => { Notification.permission = 'denied' })
  await visitor.click('#ticketAlerts')
  assert.ok(await visitor.isDisabled('#visitorNotify'))
  assert.match(await visitor.innerText('#notificationHint'), /Blocked/)
  await duplicate.evaluate(() => { delete window.Notification })
  await duplicate.click('#ticketAlerts')
  assert.ok(await duplicate.isDisabled('#visitorNotify'))
  assert.match(await duplicate.innerText('#notificationHint'), /can’t show/)
  await visitor.waitForTimeout(4500)
  assert.equal(messages.length, 5)
  assert.deepEqual(errors, [])
  console.log('Passed: visitor alerts, hidden tab, deduplication, reminders, recall, transfer, opt-out and permissions')
} finally {
  await browser.close()
  await app.close()
}
