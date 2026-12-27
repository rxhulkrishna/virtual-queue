import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { chromium } from 'playwright'
import { fixture } from './fixture.js'

const password = randomUUID()
const app = await fixture({
  STAFF_KEY: '',
  QUEUE_PILOT_CONFIG: JSON.stringify({
    queues: [
      { id:'main', company:'demo-company', location:'demo-location', locationLabel:'Demo location',
        label:'Main counter', counters:[{id:'counter-1', label:'Counter 1'}, {id:'counter-2', label:'Counter 2'}] },
      { id:'gated', company:'demo-company', location:'annex', locationLabel:'Annex',
        label:'Appointments', joinCodeRequired:true, counters:[{id:'counter-1', label:'Counter 1'}] }
    ],
    staff: ['one', 'two'].map(username => ({ username, password, queues:['main','gated'] }))
  })
})
const browser = await chromium.launch()

try {
  const url = await app.start()
  async function newView(path, width = 1200) {
    const page = await browser.newPage({viewport: {width, height: 840}})
    page.setDefaultTimeout(8000)
    await page.goto(url + path)
    return page
  }
  async function operator(counter, username) {
    const page = await newView('/staff')
    await page.fill('#username', username)
    await page.fill('#key', password)
    await page.press('#key', 'Enter')
    await page.click('#staffCounter')
    await page.click('#counterChoices [data-choice="' + counter + '"]')
    await page.locator('#counterTitle').getByText(counter === 'counter-1' ? 'Counter 1' : 'Counter 2').waitFor()
    return page
  }

  const board = await newView('/display', 390)
  const first = await operator('counter-1', 'one')
  const second = await operator('counter-2', 'two')
  const visitor = await newView('/', 390)
  await board.locator('#displayQr canvas').waitFor()
  await board.click('#fullscreen')
  await board.locator('body.full').waitFor()
  assert.ok(await board.locator('.bar').isHidden())
  await board.click('#fullscreen')
  await board.locator('.bar').waitFor()
  const entry = await board.locator('#displayJoinLink').getAttribute('href')
  await visitor.goto(new URL(entry, url).href)
  await visitor.getByRole('button', {name: 'Join queue'}).waitFor()
  assert.equal(await visitor.locator('#count').textContent(), '0')
  await visitor.click('#join')
  await visitor.locator('#number').getByText('A001').waitFor()

  await first.click('#add')
  await first.locator('#shareTitle').getByText('Walk-in A002').waitFor()
  assert.equal(await first.innerText('#shareLinkLabel'), 'Open visitor ticket')
  await first.locator('#shareQr canvas').waitFor()
  const handoff = await first.locator('#shareLink').getAttribute('href')
  const walkIn = await newView(new URL(handoff, url).href.slice(url.length), 390)
  await walkIn.locator('#number').getByText('A002').waitFor()
  await first.locator('#shareDialog').getByRole('button', {name:'Close'}).click()

  await visitor.click('#deferTicket')
  await visitor.click('#confirmAction')
  await visitor.getByText('1 ahead of you', { exact: true }).waitFor()
  await first.locator('#call').getByText(/A002/).waitFor()
  await first.click('#call')
  await walkIn.locator('#arrivalQr canvas').waitFor()
  await walkIn.getByText(/Counter 1/).first().waitFor()
  await second.locator('#call').getByText(/A001/).waitFor()
  await visitor.click('#leaveTicket')
  await visitor.locator('#confirmDialog').waitFor()
  await second.click('#call')
  await visitor.locator('#confirmDialog').waitFor({state:'hidden'})
  await visitor.locator('#arrivalQr canvas').waitFor()
  await visitor.getByText(/Counter 2/).first().waitFor()
  await board.locator('#displayCalls').getByText('A001').waitFor()
  await board.locator('#displayCalls').getByText('A002').waitFor()
  assert.equal(await board.locator('a[href*="/ticket"]').count(), 0)

  // Exercise the production scanner with video frames of a generated arrival QR.
  const qr = await walkIn.locator('#arrivalQr canvas').evaluate(canvas => ({
    width: canvas.width, height: canvas.height,
    data: Array.from(canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data)
  }))
  await first.evaluate(frame => {
    const canvas = document.createElement('canvas')
    canvas.width = frame.width
    canvas.height = frame.height
    const pixels = canvas.getContext('2d')
    const image = new ImageData(Uint8ClampedArray.from(frame.data), frame.width, frame.height)
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
      configurable: true,
      value: async () => {
        const stream = canvas.captureStream(10)
        const timer = setInterval(() => {
          if (stream.getVideoTracks()[0].readyState === 'ended') clearInterval(timer)
          pixels.putImageData(image, 0, 0)
        }, 100)
        return stream
      }
    })
  }, qr)
  await first.click('#counterMenu')
  await first.click('#transferTicket')
  await first.locator('#transferChoices [data-choice="counter-2"]:disabled').waitFor()
  assert.equal(await first.locator('#transferChoices [data-choice="counter-1"]').count(), 0)
  await first.keyboard.press('Escape')
  await first.click('#staffCounter')
  await first.locator('#counterChoices [data-choice="counter-2"]').getByText('A001 called').waitFor()
  assert.equal(await first.getAttribute('#counterChoices [aria-pressed=true]', 'data-choice'), 'counter-1')
  await first.keyboard.press('Escape')
  await first.click('#counterMenu')
  await first.click('#verifyFromMenu')
  const field = first.locator('#staffArrivalCode')
  const warning = first.locator('#arrivalError')
  const submitCode = async (value, expected) => {
    await field.fill(value)
    await warning.waitFor({state:'hidden'})
    await first.click('#verifyArrival')
    await warning.filter({hasText:expected}).waitFor()
    assert.ok(await first.locator('#staffArrival').isVisible())
  }
  const correct = await walkIn.innerText('#arrivalCode')
  const other = await visitor.innerText('#arrivalCode')
  const wrong = ['12312311','00000000','99999999'].find(code => ![correct,other].includes(code))
  let checks = 0
  first.on('request', request => {
    if (new URL(request.url()).pathname === '/api/staff/check-in') checks++
  })
  await submitCode('123', /8-digit/)
  assert.equal(checks, 0)
  await submitCode(wrong, /Invalid arrival code/)
  assert.equal(await field.getAttribute('aria-invalid'), 'true')
  assert.ok(await field.evaluate(el => el === document.activeElement && el.selectionStart === 0 && el.selectionEnd === 8))
  if (process.env.PREVIEW) await first.locator('#staffArrival').screenshot({path:'/tmp/vq-arrival-invalid.png'})
  await field.press('1')
  assert.equal(await field.inputValue(), '1')
  await warning.waitFor({state:'hidden'})
  assert.notEqual(await field.getAttribute('aria-invalid'), 'true')
  await submitCode(other, /this counter/i)
  await first.route('**/api/staff/check-in', route => route.abort(), {times:1})
  await submitCode(correct, /connection/i)
  assert.notEqual(await field.getAttribute('aria-invalid'), 'true')
  assert.equal(checks, 3)
  await first.context().setOffline(true)
  await first.locator('#verifyArrival:disabled').waitFor()
  assert.ok(await first.locator('#manualArrival').isDisabled())
  assert.ok(await warning.isVisible())
  await first.context().setOffline(false)
  await first.locator('#verifyArrival:enabled').waitFor()
  await warning.waitFor({state:'hidden'})
  assert.equal(await field.inputValue(), correct)
  await first.keyboard.press('Escape')
  await first.click('#openArrival')
  await warning.waitFor({state:'hidden'})
  assert.equal(await field.inputValue(), '')
  await first.click('#scanArrival')
  await first.getByText(/Code scanned/).waitFor()
  await first.click('#verifyArrival')
  await first.locator('#complete').waitFor()
  await walkIn.getByRole('heading', {name:'Arrival recorded'}).waitFor()
  await first.click('#complete')
  await walkIn.getByRole('heading', {name:'Visit complete'}).waitFor()

  await second.evaluate(() => {
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
      configurable: true,
      value: async () => { throw new DOMException('No camera permission', 'NotAllowedError') }
    })
  })
  await second.click('#openArrival')
  await second.click('#scanArrival')
  await second.locator('#scanStatus').getByText(/Enter the code/).waitFor()
  await second.fill('#staffArrivalCode', (await visitor.locator('#arrivalCode').textContent()).replace(/\D/g, ''))
  await second.click('#verifyArrival')
  await second.locator('#complete').waitFor()
  await second.click('#complete')
  await visitor.getByRole('heading', {name:'Visit complete'}).waitFor()
  await first.click('#shiftDetails')
  await first.click('#refreshMetrics')
  await first.locator('#detailCompleted').getByText('2').waitFor()
  await first.locator('#shiftDialog [data-close]').click()
  await first.locator('#shiftCompleted').getByText('2').waitFor()

  await first.click('#serviceControls')
  await first.click('#pauseQueue')
  await first.fill('#pauseMessage', 'Short break')
  await first.click('#confirmPause')
  await board.getByText(/Short break/).waitFor()
  await board.screenshot({path:'/tmp/vq-p1-public-display.png'})
  await first.click('#serviceControls')
  await first.click('#pauseQueue')
  await first.locator('#staffNotice').waitFor({state:'hidden'})
  await first.screenshot({path:'/tmp/vq-p1-staff-dashboard.png'})
  const gatedVisitor = await newView('/?q=gated', 390)
  await gatedVisitor.locator('#joinNotice').waitFor()
  assert.equal(await gatedVisitor.locator('#join').isDisabled(), true)
  await first.click('#staffQueue')
  await first.click('#queueChoices [data-choice="gated"]')
  await first.locator('#staffQueueName').getByText(/Appointments/).waitFor()
  await first.click('#makeJoinCode')
  await first.locator('#shareQr canvas').waitFor()
  const temporaryJoin = new URL(await first.locator('#shareLink').getAttribute('href'), url)
  assert.match(temporaryJoin.hash, /^#join=[a-f0-9]{32}$/)
  assert.equal(temporaryJoin.searchParams.get('q'), 'gated')
  await gatedVisitor.goto(temporaryJoin.href)
  await gatedVisitor.click('#join')
  await gatedVisitor.locator('#number').getByText('A001').waitFor()
  await first.locator('#shareDialog').getByRole('button', {name:'Close'}).click()
  await first.click('#profile')
  assert.equal(await first.innerText('#accountName'), 'one')
  assert.equal(await first.innerText('#accountLocation'), 'Annex')
  await first.click('#out')
  await first.getByRole('button', {name:'Sign in'}).waitFor()
  const db = new DatabaseSync(app.database)
  try {
    db.exec("PRAGMA busy_timeout=5000; UPDATE staff_sessions SET expiresAt=unixepoch()-1 WHERE username='two'")
    await second.getByRole('button', {name:'Sign in'}).waitFor()
    await second.locator('#connection').getByText(/session ended/).waitFor()
    assert.equal(await second.locator('#desk').isVisible(), false)
  } finally {
    db.close()
  }
  console.log('Passed: P1 public display, private walk-in, deferral, two counters, camera and manual arrival, shift totals and pause')
} finally {
  await browser.close()
  await app.close()
}
