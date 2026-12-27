import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { chromium } from 'playwright'
import { fixture } from './fixture.js'

const env = {}
const app = await fixture(env)
const browser = await chromium.launch()
const errors = []
async function open() {
  const page = await browser.newPage()
  page.setDefaultTimeout(12000)
  page.on('pageerror', error => errors.push(error.message))
  return page
}
try {
  const url = await app.start()
  const join = async () => {
    const result = await fetch(url + '/api/join', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: randomBytes(32).toString('hex') })
    })
    assert.equal(result.status, 200)
  }
  const page = await open()
  const missing = await page.goto(url + '/missing-page')
  assert.equal(missing.status(), 404)
  await page.getByRole('heading', { name:'Page not found' }).waitFor()
  const recovery = page.getByRole('main').getByRole('link')
  assert.equal(await recovery.count(), 1)
  assert.equal(await recovery.innerText(), 'Back to home')
  for (const width of [320, 1280]) {
    await page.setViewportSize({ width, height: 720 })
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    if (process.env.PREVIEW) await page.screenshot({ path: '/tmp/vq-404-' + width + '.png' })
  }
  await recovery.focus()
  await page.keyboard.press('Enter')
  await page.waitForURL(url + '/')
  const live = page.locator('#liveStatus[data-state="live"]')
  await live.waitFor()
  await page.context().setOffline(true)
  await page.locator('#liveStatus[data-state="offline"]').waitFor()
  await join()
  await page.context().setOffline(false)
  await page.locator('#count').getByText('1').waitFor()
  await live.waitFor()

  // The same browser stays open while the original process and its stream disappear.
  env.PORT = new URL(url).port
  await app.stop()
  await live.waitFor({state:'hidden'})
  assert.equal(await app.start(), url)
  await join()
  await page.locator('#count').getByText('2').waitFor()
  await live.waitFor()

  const fallback = await open()
  await fallback.route('**/api/events', route => route.abort())
  await fallback.goto(url + '/display')
  await fallback.locator('#liveStatus[data-state="polling"]').waitFor()
  await fallback.locator('#displayWaiting').getByText('2 people waiting').waitFor()
  await join()
  await fallback.locator('#displayWaiting').getByText('3 people waiting').waitFor()
  await fallback.unroute('**/api/events')
  await fallback.locator('#liveStatus[data-state="live"]').waitFor({timeout:30000})

  const unavailable = await open()
  await unavailable.route('**/api/display', route => route.fulfill({
    status:503, contentType:'text/html', body:'<h1>Maintenance</h1>'
  }), {times:1})
  await unavailable.goto(url)
  await unavailable.locator('#connection').filter({hasText:/temporarily unavailable|retrying/i}).waitFor()
  await unavailable.locator('#count').getByText('3').waitFor()
  const pause = async paused => {
    const response = await fetch(url + '/api/staff/pause', {
      method:'POST', headers: { 'Content-Type':'application/json', Authorization:'Bearer ' + app.key },
      body:JSON.stringify({ paused })
    })
    assert.equal(response.status, 200)
  }
  // Exercise the visibility handler deterministically in headless Chromium.
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value:true, configurable:true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  let hiddenRequests = 0
  page.on('request', () => hiddenRequests++)
  await pause(true)
  await fallback.locator('#displayState').getByText('Paused').waitFor()
  await unavailable.locator('#homeState').getByText('Paused').waitFor()
  assert.equal(hiddenRequests, 0)
  await page.evaluate(() => {
    delete document.hidden
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await page.locator('#homeState').getByText('Paused').waitFor()
  assert.ok(await page.locator('#join').isDisabled())
  await pause(false)
  await page.locator('#homeState').getByText('Open').waitFor()
  await fallback.locator('#displayQr canvas').waitFor()
  assert.deepEqual(errors, [])
  console.log('404 navigation, offline catch-up, server restart, fallback polling and maintenance recovery passed.')
} finally {
  await browser.close()
  await app.close()
}
