import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { fixture } from './fixture.js'

const app = await fixture()
const browser = await chromium.launch()
try {
  const url = await app.start()
  const staff = await browser.newPage()
  await staff.goto(url + '/staff')
  await staff.fill('#key', app.key)
  await staff.click('#login button[type=submit]')
  await staff.locator('#desk').waitFor()

  async function loseFirstResponse(path, button, result) {
    const attempts = []
    const intercept = async route => {
      attempts.push(route.request().postDataJSON())
      if (attempts.length > 1) return route.continue()
      const response = await route.fetch()
      assert.equal(response.status(), 200)
      await route.abort()
    }
    await staff.route('**/api/staff/' + path, intercept)
    await staff.click(button)
    await result.waitFor()
    await staff.unroute('**/api/staff/' + path, intercept)
    assert.equal(attempts.length, 2)
    assert.deepEqual(attempts[0], attempts[1])
  }

  await loseFirstResponse('walk-in', '#add', staff.locator('#shareDialog'))
  await staff.keyboard.press('Escape')
  await staff.locator('#total').getByText('1', { exact: true }).waitFor()
  await loseFirstResponse('call', '#call', staff.locator('#activeNumber').getByText('A001'))
  await staff.locator('#total').getByText('0', { exact: true }).waitFor()

  let attempts = 0
  await staff.route('**/api/staff/walk-in', async route => {
    attempts++
    await route.fulfill({ status: 429, headers: { 'Retry-After': '5' },
      json: { error: 'Rate limited.', retryable: true } })
  })
  await staff.click('#add')
  await staff.getByText('Too many requests. Try again in 5 seconds.').waitFor()
  assert.equal(attempts, 1, 'The browser must never immediately replay a rate-limited write')

  const visitor = await browser.newPage()
  const reads = []
  const streams = []
  await visitor.route('**/api/display', async route => {
    reads.push(Date.now())
    if (reads.length > 1) return route.continue()
    await route.fulfill({ status: 503, headers: { 'Retry-After': '2' }, contentType: 'text/html', body: 'Upstream unavailable' })
  })
  await visitor.route('**/api/events', async route => {
    streams.push(Date.now())
    if (streams.length > 1) return route.continue()
    await route.fulfill({ status: 429, headers: { 'Retry-After': '2' }, json: { error: 'Rate limited.' } })
  })
  await visitor.goto(url)
  await visitor.locator('#join:enabled').waitFor()
  assert.equal(reads.length, 2)
  assert.ok(reads[1] - reads[0] >= 1900, 'The browser must wait for Retry-After before repeating a read')
  await visitor.locator('#liveStatus[data-state="live"]').waitFor()
  assert.equal(streams.length, 2)
  assert.ok(streams[1] - streams[0] >= 1900, 'The browser must wait for Retry-After before reopening the stream')
  console.log('Passed: lost staff responses, unchanged retry keys, no replay on rate limit and delayed read recovery')
} finally {
  await browser.close()
  await app.close()
}
