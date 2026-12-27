import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { chromium } from 'playwright'
import { fixture } from './fixture.js'

const app = await fixture()
const browser = await chromium.launch()
try {
  const url = await app.start()
  const contexts = await Promise.all(Array.from({ length: 3 }, () => browser.newContext()))
  const [visitor, display, home] = await Promise.all(contexts.map(context => context.newPage()))
  async function post(path, body, staff = false) {
    const response = await fetch(url + '/api/' + path, {
      method: 'POST', body: JSON.stringify(body),
      headers: {
        'Content-Type': 'application/json',
        ...(staff && { Authorization: 'Bearer ' + app.key })
      }
    })
    assert.equal(response.status, 200)
    return response.json()
  }

  const key = randomBytes(32).toString('hex')
  const joined = await post('join', { key })
  await post('staff/call', { head: joined.id }, true)
  await Promise.all([
    visitor.goto(url + '/ticket#' + key),
    display.goto(url + '/display'),
    home.goto(url)
  ])
  await visitor.locator('#arrivalQr canvas').waitFor()
  const arrivalCode = await visitor.locator('#arrivalCode').textContent()
  await display.locator('#displayQr canvas').waitFor()
  await display.locator('#displayCalls').getByText('A001').waitFor()
  await home.locator('#joinIntro').getByText('Now serving A001').waitFor()

  await Promise.all(contexts.map(context => context.setOffline(true)))
  await visitor.getByRole('heading', { name: 'Ticket status unavailable' }).waitFor()
  await visitor.locator('#connection').getByText(/live updates will resume when you reconnect/i).waitFor()
  assert.equal(await visitor.locator('#number').textContent(), 'A001')
  assert.ok(await visitor.locator('#copy').isEnabled())
  assert.ok(await visitor.locator('#ticketArrival').isHidden())
  assert.ok(await visitor.locator('#serving').isHidden())
  await display.getByRole('heading', { name: 'Live display unavailable' }).waitFor()
  assert.ok(await display.locator('#displayCalls').isHidden())
  assert.ok(await display.locator('#displayQr').isHidden())
  assert.ok(await display.locator('#displayJoinLink').isHidden())
  await home.locator('#joinIntro').getByText('Queue status is unavailable.').waitFor()
  assert.ok(await home.locator('#join').isDisabled())

  await Promise.all(contexts.map(context => context.setOffline(false)))
  await visitor.locator('#arrivalQr canvas').waitFor()
  assert.equal(await visitor.locator('#arrivalCode').textContent(), arrivalCode)
  await display.locator('#displayCalls').getByText('A001').waitFor()
  await display.locator('#displayQr canvas').waitFor()
  await home.locator('#joinIntro').getByText('Now serving A001').waitFor()

  let missingQueueReads = 0
  for (const page of [home, display]) {
    page.on('request', request => {
      if (new URL(request.url()).pathname === '/api/display') missingQueueReads++
    })
  }
  await Promise.all([home.goto(url + '/?q=missing'), display.goto(url + '/display?q=missing')])
  await home.locator('#joinIntro').getByText('Queue not found.').waitFor()
  await home.locator('#connection').getByText('Check your join link or ask staff for the current QR code.').waitFor()
  await display.getByRole('heading', { name: 'Queue not found' }).waitFor()
  assert.ok(await home.locator('#join').isDisabled())
  assert.ok(await display.locator('#displayQr').isHidden())
  // Toggling the connection must not restart the permanent failure.
  for (const context of [contexts[1], contexts[2]]) await context.setOffline(true)
  for (const context of [contexts[1], contexts[2]]) await context.setOffline(false)
  await Promise.all([home, display].map(page => page.waitForLoadState('load')))
  assert.equal(missingQueueReads, 2)
  console.log('Passed: stale public status, recovery of the same ticket and QR, and unavailable queue guidance')
} finally {
  await browser.close()
  await app.close()
}
