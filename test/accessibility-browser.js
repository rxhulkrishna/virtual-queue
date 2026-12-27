import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { fixture } from './fixture.js'

const app = await fixture()
const browser = await chromium.launch()

async function focusWithTab(page, target, direction = 'Tab') {
  await target.waitFor()
  for (let i = 0; i < 45; i++) {
    if (await target.evaluate(element => element === document.activeElement)) return
    await page.keyboard.press(direction)
  }
  assert.fail('Could not reach ' + await target.getAttribute('id') + ' with ' + direction)
}

async function activate(page, id, direction) {
  await focusWithTab(page, page.locator('#' + id), direction)
  await page.keyboard.press('Enter')
}

async function assertFocused(page, id) {
  await page.waitForFunction(id => document.activeElement?.id === id, id)
}

async function checkReflow(page, width, size = '100%') {
  await page.setViewportSize({ width, height: 844 })
  await page.evaluate(size => { document.documentElement.style.fontSize = size }, size)
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    'Page must reflow at ' + width + ' pixels and ' + size + ' text')
}

try {
  const url = await app.start()
  const visitor = await browser.newPage()
  const staff = await browser.newPage()
  await Promise.all([visitor.goto(url), staff.goto(url + '/staff')])
  const key = staff.locator('#key')
  await focusWithTab(staff, key)
  await staff.keyboard.type(app.key)
  await staff.keyboard.press('Enter')
  await assertFocused(staff, 'staffTitle')
  await staff.getByText('No one is waiting.', { exact: true }).waitFor()
  await activate(staff, 'serviceControls')
  await activate(staff, 'editCapacity')
  await staff.locator('#capacityDialog').waitFor()
  await staff.keyboard.press('Escape')
  await assertFocused(staff, 'serviceControls')

  let releaseTicket
  const ticketLoad = new Promise(resolve => { releaseTicket = resolve })
  await visitor.route('**/api/ticket', async route => { await ticketLoad; await route.continue() }, { times: 1 })
  await activate(visitor, 'join')
  await visitor.getByRole('heading', { name: 'Checking ticket…' }).waitFor()
  assert.ok(await visitor.locator('#copy').isDisabled())
  releaseTicket()
  await visitor.getByRole('heading', { name: 'You’re next' }).waitFor()
  await activate(visitor, 'leaveTicket')
  await visitor.locator('#confirmDialog').waitFor()
  const cancel = visitor.locator('#confirmDialog button[value="cancel"]')
  assert.ok(await cancel.evaluate(element => element === document.activeElement))
  await visitor.keyboard.press('Enter')
  await assertFocused(visitor, 'leaveTicket')
  await visitor.getByRole('heading', { name: 'You’re next' }).waitFor()

  await activate(visitor, 'leaveTicket')
  await visitor.locator('#confirmDialog').waitFor()
  await activate(staff, 'call')
  await assertFocused(staff, 'arrive')
  await visitor.getByRole('heading', { name: 'You’ve been called' }).waitFor()
  await visitor.locator('#confirmDialog').waitFor({ state: 'hidden' })
  await assertFocused(visitor, 'copy')
  assert.match(await visitor.locator('#ticketUpdate').textContent(), /A001.*Counter 1/)
  for (const width of [1280, 768, 390]) await checkReflow(visitor, width)
  await checkReflow(visitor, 320, '200%')
  await visitor.locator('#arrivalQr canvas').waitFor()
  if (process.env.PREVIEW) await visitor.screenshot({ path: '/tmp/vq-5b-ticket.png', fullPage: true })
  await focusWithTab(visitor, visitor.locator('#ticketAlerts'))
  await visitor.keyboard.press('Enter')
  await visitor.locator('#ticketAlertDialog').waitFor()
  await visitor.keyboard.press('Escape')
  await assertFocused(visitor, 'ticketAlerts')
  await checkReflow(staff, 320, '200%')
  if (process.env.PREVIEW) await staff.screenshot({ path: '/tmp/vq-5b-staff.png', fullPage: true })
  await activate(staff, 'arrive')
  await assertFocused(staff, 'complete')
  await activate(staff, 'complete')
  await visitor.getByRole('heading', { name: 'Visit complete' }).waitFor()
  console.log('Passed: loading and empty states, keyboard-only visit, safe confirmation focus, live focus recovery and responsive ticket reflow')
} finally {
  await browser.close()
  await app.close()
}
