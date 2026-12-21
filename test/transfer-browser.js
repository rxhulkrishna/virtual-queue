import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { fixture } from './fixture.js'

const app = await fixture()
const browser = await chromium.launch()
const errors = []
try {
  const url = await app.start()
  async function open(path, width) {
    const page = await browser.newPage({ viewport: { width, height: 844 } })
    page.setDefaultTimeout(8000)
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(url + path)
    if (path === '/staff') {
      await page.fill('#key', app.key)
      await page.press('#key', 'Enter')
      await page.locator('#desk').waitFor()
    }
    return page
  }

  const visitor = await open('/', 390)
  const display = await open('/display', 1024)
  const first = await open('/staff', 1200)
  const second = await open('/staff', 320)
  await visitor.click('#join')
  await visitor.locator('#number').getByText('A001').waitFor()
  const privateUrl = visitor.url()
  await first.click('#call')
  await visitor.locator('#arrivalQr canvas').waitFor()
  const code = await visitor.innerText('#arrivalCode')
  assert.match(code, /^\d{8}$/)
  await second.click('#staffCounter')
  await second.click('#counterChoices [data-choice="counter-2"]')
  await second.locator('#counterTitle').getByText('Counter 2').waitFor()

  async function checkDestination(name) {
    await visitor.locator('#position').getByText(new RegExp(name)).waitFor()
    const row = display.locator('#displayCalls li').filter({ hasText: 'A001' })
    await row.getByText(name, { exact: true }).waitFor()
    assert.equal(await row.count(), 1)
    assert.equal(visitor.url(), privateUrl)
  }
  await checkDestination('Counter 1')
  await second.click('#counterMenu')
  await second.click('#pauseCounter')
  await first.click('#counterMenu')
  await first.click('#transferTicket')
  const destination = '#transferChoices [data-choice="counter-2"]'
  await first.locator(destination + ':disabled').waitFor()
  await first.locator(destination).getByText(/Paused/i).waitFor()
  if (process.env.PREVIEW) await first.locator('#transferDialog').screenshot({path:'/tmp/vq-paused.png'})
  await second.click('#counterMenu')
  await second.click('#pauseCounter')
  await first.locator(destination + ':enabled').waitFor()
  await first.locator(destination).press('Enter')
  await first.locator('#confirmDialog').waitFor()
  assert.match(await first.innerText('#confirmDialog'), /A001/)
  assert.match(await first.innerText('#confirmDialog'), /Counter 2/)
  await first.keyboard.press('Escape')
  await checkDestination('Counter 1')

  await first.click('#counterMenu')
  await first.click('#transferTicket')
  await first.click(destination)
  await first.locator('#confirmDialog').waitFor()
  await second.click('#counterMenu')
  await second.click('#pauseCounter')
  await first.locator('#confirmDialog').waitFor({ state: 'hidden' })
  await first.getByText('That counter is no longer available.').waitFor()
  await checkDestination('Counter 1')
  await second.click('#counterMenu')
  await second.click('#pauseCounter')

  // Lose the response after the server commits. Retrying must preserve the transfer.
  const requests = []
  await first.route('**/api/staff/transfer', async route => {
    requests.push(route.request().postDataJSON().requestId)
    if (requests.length > 1) return route.continue()
    const response = await route.fetch()
    assert.equal(response.status(), 200)
    await route.abort()
  })
  await first.click('#counterMenu')
  await first.click('#transferTicket')
  await first.click(destination)
  await first.click('#confirmAction')
  await first.locator('#emptyCounter').waitFor()
  assert.equal(await first.innerText('#counterTitle'), 'Counter 1')
  assert.equal(requests.length, 2)
  assert.equal(requests[0], requests[1])
  await checkDestination('Counter 2')
  assert.equal(await visitor.innerText('#arrivalCode'), code)
  await second.click('#openArrival')
  await second.fill('#staffArrivalCode', code)
  await second.click('#verifyArrival')
  await second.locator('#complete').waitFor()
  await visitor.getByRole('heading', {name:'Arrival recorded'}).waitFor()

  await second.click('#counterMenu')
  await second.click('#transferTicket')
  const dialog = second.locator('#transferDialog')
  await dialog.waitFor()
  assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= innerWidth))
  if (process.env.PREVIEW) await second.screenshot({path:'/tmp/vq-transfer.png'})
  await second.click('#transferChoices [data-choice="counter-1"]')
  if (process.env.PREVIEW) await second.screenshot({path:'/tmp/vq-confirm.png'})
  await second.click('#confirmAction')
  await second.locator('#emptyCounter').waitFor()
  assert.equal(await second.innerText('#counterTitle'), 'Counter 2')
  await checkDestination('Counter 1')
  await first.locator('#complete').waitFor()
  assert.ok(await first.locator('#arrive').isHidden())
  await first.click('#complete')
  await visitor.getByRole('heading', {name:'Visit complete'}).waitFor()
  assert.deepEqual(errors, [])
  console.log('Passed: called and in-service transfers, pause, retry, QR, public display and private ticket')
} finally {
  await browser.close()
  await app.close()
}
