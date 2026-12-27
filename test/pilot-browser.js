import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium } from 'playwright'
import { fixture } from './fixture.js'

const soakSeconds = Number(process.env.PILOT_SOAK_SECONDS ?? 27)
assert.ok(Number.isSafeInteger(soakSeconds) && soakSeconds >= 27 && soakSeconds <= 3600,
  'PILOT_SOAK_SECONDS must be an integer from 27 to 3600')
const env = { RETURN_WINDOW_SECONDS: String(soakSeconds + 180) }
const app = await fixture(env)
const browser = await chromium.launch()
const errors = []
try {
  const url = await app.start()
  async function open(path, viewport = { width: 1280, height: 800 }) {
    const page = await browser.newPage({ viewport })
    page.setDefaultTimeout(12000)
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(url + path)
    if (path === '/staff') {
      await page.fill('#key', app.key)
      await page.press('#key', 'Enter')
      await page.locator('#desk').waitFor()
    }
    return page
  }
  const [visitor, board, first, second] = await Promise.all([
    open('/', { width: 390, height: 844 }), open('/display'), open('/staff'), open('/staff')
  ])
  const live = board.locator('#liveStatus[data-state="live"]')
  const boardTicket = number => board.locator('#displayCalls').getByText(number, { exact: true })
  const deskTicket = (page, number) => page.locator('#activeNumber').getByText(number, { exact: true })
  await visitor.click('#join')
  await visitor.locator('#number').getByText('A001', { exact: true }).waitFor()
  const privateLink = visitor.url()
  await first.click('#add')
  const share = first.locator('#shareLink')
  await share.waitFor()
  const handoff = await share.getAttribute('href')
  assert.notEqual(handoff, privateLink)
  const walkIn = await open(new URL(handoff).pathname + new URL(handoff).hash, { width: 390, height: 844 })
  await walkIn.locator('#number').getByText('A002', { exact: true }).waitFor()
  await first.keyboard.press('Escape')

  const queued = []
  let release
  const bothReady = new Promise(resolve => { release = resolve })
  for (const page of [first, second]) {
    await page.getByRole('button', { name: 'Call next · A001' }).waitFor()
    await page.route('**/api/staff/call', async route => {
      queued.push(route.request().postDataJSON())
      if (queued.length === 2) release()
      await bothReady
      await route.continue()
    }, { times: 1 })
  }
  const attempts = [first, second].map(page => page.waitForResponse(response => response.url().endsWith('/api/staff/call')))
  await Promise.all([first.click('#call'), second.click('#call')])
  const results = await Promise.all(attempts)
  assert.deepEqual(results.map(response => response.status()).sort(), [200, 409])
  assert.deepEqual(queued.map(({ head, counter }) => [head, counter]), [[1, 'counter-1'], [1, 'counter-1']])
  await Promise.all([deskTicket(first, 'A001').waitFor(), deskTicket(second, 'A001').waitFor(), boardTicket('A001').waitFor()])
  await visitor.locator('#arrivalQr canvas').waitFor()

  await second.click('#staffCounter')
  await second.click('#counterChoices [data-choice="counter-2"]')
  await second.getByRole('button', { name: 'Call next · A002' }).click()
  await boardTicket('A002').waitFor()
  await walkIn.locator('#arrivalQr canvas').waitFor()

  // Observe several real SSE keepalive intervals without resetting the stream.
  await live.waitFor()
  let idleRequests = 0
  const countIdle = request => { if (new URL(request.url()).pathname.startsWith('/api/')) idleRequests++ }
  board.on('request', countIdle)
  await delay(soakSeconds * 1000)
  assert.equal(idleRequests, 0, 'A stable display must not poll or reopen its stream')
  assert.ok(await live.isVisible())
  assert.ok(await boardTicket('A001').isVisible() && await boardTicket('A002').isVisible())
  board.off('request', countIdle)

  // Change state during an outage. Both screens must converge on the committed state.
  await Promise.all([board.context().setOffline(true), visitor.context().setOffline(true)])
  await board.getByRole('heading', { name: 'Live display unavailable' }).waitFor()
  await first.click('#serviceControls')
  await first.click('#pauseQueue')
  await first.click('#confirmPause')
  await first.click('#arrive')
  await first.click('#complete')
  await Promise.all([board.context().setOffline(false), visitor.context().setOffline(false)])
  await visitor.getByRole('heading', { name: 'Visit complete' }).waitFor()
  assert.equal(visitor.url(), privateLink)
  await live.waitFor()
  await boardTicket('A001').waitFor({ state: 'hidden' })
  await boardTicket('A002').waitFor()
  await board.locator('#displayState').getByText('Paused', { exact: true }).waitFor()
  assert.ok(await board.locator('#displayQr').isHidden())

  // Reopen the same database and port while the second counter has an active visit.
  const code = await walkIn.locator('#arrivalCode').textContent()
  env.PORT = new URL(url).port
  await app.stop()
  await live.waitFor({ state: 'hidden' })
  assert.equal(await app.start(), url)
  await live.waitFor()
  await boardTicket('A002').waitFor()
  await deskTicket(second, 'A002').waitFor()
  await walkIn.locator('#arrivalQr canvas').waitFor()
  assert.equal(await walkIn.locator('#arrivalCode').textContent(), code)
  await second.click('#arrive')
  await second.click('#complete')
  await walkIn.getByRole('heading', { name: 'Visit complete' }).waitFor()
  await board.getByText('No tickets called yet.').waitFor()
  await second.click('#serviceControls')
  await second.click('#closeIntake')
  await second.click('#confirmCloseIntake')
  await second.click('#serviceControls')
  await second.click('#endService')
  await second.click('#confirmAction')
  await board.getByRole('heading', { name: 'Service has ended' }).waitFor()
  assert.ok(await board.locator('#displayQr').isHidden())
  await live.waitFor()
  idleRequests = 0
  board.on('request', countIdle)
  await delay(4000)
  assert.equal(idleRequests, 0, 'An ended service must stay idle while connected')
  assert.deepEqual(errors, [])
  console.log('Passed: concurrent staff tabs, ' + soakSeconds + 's display soak with no API reads, active-visit outage and restart recovery')
} finally {
  await browser.close()
  await app.close()
}
