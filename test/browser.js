import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { fixture } from './fixture.js'

const f = await fixture()
const browser = await chromium.launch()
const errors = []
async function session(path, mobile = false) {
  const context = await browser.newContext({
    viewport: mobile ? {width:390,height:844} : {width:1200,height:900},
    permissions:['clipboard-read','clipboard-write']
  })
  const page = await context.newPage()
  page.setDefaultTimeout(7000)
  page.on('pageerror', e => errors.push(e.message))
  page.on('response', response => {
    const type = response.request().resourceType()
    if (['script', 'stylesheet', 'image'].includes(type) && !response.ok() && response.status() !== 304) {
      errors.push(type + ' failed: ' + new URL(response.url()).pathname)
    }
  })
  await page.goto(path)
  return page
}
try {
  const url = await f.start()
  const staff = await session(url + '/staff')
  await staff.fill('#key', f.key)
  await staff.press('#key', 'Enter')
  await staff.locator('#desk').waitFor()
  assert.ok(await staff.locator('#staffTitle').evaluate(el => el === document.activeElement))
  const visitor = await session(url, true)
  await visitor.locator('#count').getByText('0').waitFor()
  if (process.env.PREVIEW) await visitor.screenshot({path:'/tmp/vq-home.png'})
  assert.ok(await visitor.getByRole('heading', { name: 'Main counter' }).isVisible())
  await visitor.route('**/api/join', async route => {
    const response = await route.fetch()
    assert.equal(response.status(), 200)
    await route.abort()
  }, { times: 1 })
  await visitor.click('#join')
  await visitor.getByRole('button', { name: /Retry joining/ }).waitFor()
  await visitor.click('#join')
  await visitor.getByText('You’re next').waitFor()
  await visitor.click('#copy')
  await visitor.getByText('Link copied').waitFor()
  const link = await visitor.evaluate(() => navigator.clipboard.readText())
  assert.ok(link === visitor.url() && link.startsWith(url + '/ticket#'))
  await visitor.goto(url)
  let reopenJoined = false
  await visitor.route('**/api/join', route => {
    reopenJoined = true
    return route.abort()
  })
  await visitor.getByRole('button', { name: /Reopen my ticket/ }).click()
  await visitor.getByText('You’re next').waitFor()
  assert.equal(reopenJoined, false)
  assert.ok(visitor.url() === link, 'Same-browser recovery must preserve the original ticket link')
  await visitor.context().close()
  await staff.getByText('Call next · A001').waitFor()
  await staff.route('**/api/staff/queue', route => route.abort())
  await staff.click('#add')
  await staff.locator('#shareQr canvas').waitFor()
  await staff.click('#shareDialog [data-close]')
  await staff.getByText('Walk-in added. Give the visitor A002.').waitFor()
  await staff.locator('#add:enabled').waitFor()
  assert.equal(await staff.textContent('#error'), '', 'A saved walk-in should never prompt a retry')
  await staff.getByText('Saved. Refreshing the waiting list…').waitFor()
  assert.equal(await staff.locator('#call').isDisabled(), true)
  await staff.unroute('**/api/staff/queue')
  await staff.locator('#total').getByText('2').waitFor()
  const recovered = await session(link, true)
  await recovered.getByText('0 ahead of you').waitFor()
  await recovered.getByText('A001', {exact:true}).waitFor()
  await recovered.keyboard.press('Tab')
  await recovered.getByRole('link', { name: 'Skip to content' }).press('Enter')
  assert.equal(recovered.url(), link, 'Skip link must preserve the private ticket fragment')
  assert.ok(await recovered.locator('#main').evaluate(el => el === document.activeElement))
  await staff.locator('#call').press('Enter')
  await recovered.getByText('You’ve been called').waitFor()
  await staff.getByText('Active ticket · A001').waitFor()
  assert.ok(await staff.locator('#arrive').evaluate(el => el === document.activeElement))
  assert.equal(await staff.locator('#call').isDisabled(), true)
  assert.equal(await staff.locator('#missed').isDisabled(), true)
  for (const width of [1440, 1024, 768, 390, 320]) {
    await staff.setViewportSize({width, height: 844})
    assert.ok(await staff.evaluate(() => {
      const counter = document.querySelector('.counter-column').getBoundingClientRect()
      const queue = document.querySelector('.queue-column').getBoundingClientRect()
      const aligned = innerWidth > 770 ? counter.left >= queue.right : queue.top >= counter.bottom
      return aligned && document.documentElement.scrollWidth <= innerWidth
    }), 'Staff layout must fit and match its breakpoint at ' + width + 'px')
  }
  await staff.evaluate(() => { document.documentElement.style.fontSize = '200%' })
  assert.ok(await staff.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await staff.evaluate(() => { document.documentElement.style.fontSize = '' })
  await staff.setViewportSize({width:1200, height:900})
  await recovered.reload()
  await recovered.getByText('You’ve been called').waitFor()
  await staff.click('#counterMenu')
  assert.deepEqual(await staff.locator('#counterDialog .choice:visible').evaluateAll(items => items.map(item => item.id)),
    ['verifyFromMenu', 'recall', 'missed', 'pauseCounter', 'transferTicket', 'cancel'])
  assert.equal(await staff.innerText('#recallHint'), 'Restart the three-minute return window')
  assert.ok(await staff.locator('#missed').isDisabled())
  await recovered.route('**/api/ticket', route => route.abort())
  await staff.click('#recall')
  await staff.getByText('Recalled A001.').waitFor()
  await recovered.getByText(/Last checked at/).waitFor()
  await recovered.unroute('**/api/ticket')
  await recovered.getByText(/Last checked at/).waitFor({state:'hidden'})
  await staff.click('#arrive')
  await recovered.getByText('Arrival recorded', {exact:true}).waitFor()
  await staff.click('#complete')
  await recovered.getByText('Visit complete').waitFor()
  let receiptReads = 0
  recovered.on('request', request => {
    if (new URL(request.url()).pathname === '/api/ticket') receiptReads++
  })
  await staff.getByText('Call next · A002').waitFor()
  await staff.click('#call')
  await staff.getByText('Active ticket · A002').waitFor()
  await recovered.getByText('Visit complete').waitFor()
  assert.equal(await recovered.textContent('#number'), 'A001')
  await staff.click('#counterMenu')
  await staff.click('#cancel')
  await staff.keyboard.press('Escape')
  assert.equal(await staff.innerText('#activeNumber'), 'A002')
  await staff.click('#counterMenu')
  await staff.click('#cancel')
  await staff.click('#confirmAction')
  await staff.getByText('Cancelled A002.').waitFor()
  await staff.getByText('No one is waiting.').waitFor()

  const bad = await session(url + '/ticket#' + 'a'.repeat(64))
  await bad.getByText('Ticket link unavailable').waitFor()
  assert.equal(await staff.textContent('#total'), '0')
  assert.equal(receiptReads, 0, 'Completed tickets stop following subsequent visits')
  const stale = await recovered.context().newPage()
  await stale.goto(link)
  await stale.getByText('Visit complete').waitFor()
  await recovered.click('#joinAgain')
  await recovered.waitForURL(url + '/')
  await stale.reload()
  await stale.getByText('Visit complete').waitFor()
  assert.equal(await stale.evaluate(() => localStorage.getItem('ticket')), null)
  await stale.close()
  await recovered.getByRole('button', {name:/Join queue/}).click()
  await recovered.getByText('A003', {exact:true}).waitFor()
  await staff.getByText('Call next · A003').waitFor()
  await staff.click('#call')
  await recovered.getByText('You’ve been called').waitFor()
  const db = new DatabaseSync(f.database)
  try {
    db.exec('PRAGMA busy_timeout=5000')
    db.exec('UPDATE tickets SET returnBy=unixepoch()-1 WHERE id=3')
    await staff.click('#counterMenu')
    await staff.locator('#missed:enabled').click()
    await recovered.getByText('Turn missed').waitFor()
    db.exec('UPDATE tickets SET resolvedAt=unixepoch()-86401 WHERE id=3')
    await recovered.reload()
    await recovered.getByText('Ticket link expired').waitFor()
  } finally {
    db.close()
  }
  assert.equal(await staff.textContent('#total'), '0')
  await staff.click('#profile')
  await staff.click('#out')
  await staff.getByRole('button', { name: 'Sign in' }).waitFor()
  assert.equal(await staff.locator('#desk').isVisible(), false)
  assert.deepEqual(errors, [])
  console.log('Passed: visitor recovery, staff lifecycle, recall, missed turn, expiry and reconnect')
} finally {
  await browser.close()
  await f.close()
}
