import assert from 'node:assert/strict'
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
    await page.locator('#staffCounter').selectOption(counter)
    return page
  }

  const board = await newView('/display', 390)
  const first = await operator('counter-1', 'one')
  const second = await operator('counter-2', 'two')
  const visitor = await newView('/', 390)
  await board.locator('#displayQr canvas').waitFor()
  const entry = await board.locator('#displayJoinLink').getAttribute('href')
  await visitor.goto(new URL(entry, url).href)
  await visitor.getByRole('button', {name: 'Join queue'}).waitFor()
  assert.equal(await visitor.locator('#count').textContent(), '0')
  await visitor.click('#join')
  await visitor.locator('#number').getByText('A001').waitFor()

  await first.click('#add')
  await first.click('#showHandoff')
  await first.locator('#shareQr canvas').waitFor()
  const handoff = await first.locator('#shareLink').getAttribute('href')
  const walkIn = await newView(new URL(handoff, url).href.slice(url.length), 390)
  await walkIn.locator('#number').getByText('A002').waitFor()
  await first.locator('#shareDialog').getByRole('button', {name:'Close'}).click()

  visitor.once('dialog', dialog => dialog.accept())
  await visitor.click('#deferTicket')
  await visitor.getByText('1 ahead of you').waitFor()
  await first.locator('#call').getByText(/A002/).waitFor()
  await first.click('#call')
  await walkIn.locator('#arrivalQr canvas').waitFor()
  await walkIn.getByText(/Counter 1/).first().waitFor()
  await second.locator('#call').getByText(/A001/).waitFor()
  await second.click('#call')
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
  await second.click('#scanArrival')
  await second.locator('#scanStatus').getByText(/Enter the code/).waitFor()
  await second.fill('#staffArrivalCode', (await visitor.locator('#arrivalCode').textContent()).replace(/\D/g, ''))
  await second.click('#verifyArrival')
  await second.locator('#complete').waitFor()
  await second.click('#complete')
  await visitor.getByRole('heading', {name:'Visit complete'}).waitFor()
  await first.click('#refreshMetrics')
  await first.locator('#shiftCompleted').getByText('2').waitFor()

  await first.click('#pauseQueue')
  await first.fill('#pauseMessage', 'Short break')
  await first.click('#confirmPause')
  await board.getByText(/Short break/).waitFor()
  await board.screenshot({path:'/tmp/vq-p1-public-display.png'})
  await first.click('#pauseQueue')
  await first.locator('#staffNotice').waitFor({state:'hidden'})
  await first.evaluate(() => window.scrollTo(0, 0))
  await first.screenshot({path:'/tmp/vq-p1-staff-dashboard.png'})
  const gatedVisitor = await newView('/?q=gated', 390)
  await gatedVisitor.locator('#joinNotice').waitFor()
  assert.equal(await gatedVisitor.locator('#join').isDisabled(), true)
  await first.locator('#staffQueue').selectOption('gated')
  await first.locator('#staffQueueName').getByText(/Appointments/).waitFor()
  await first.click('#makeJoinCode')
  await first.locator('#shareQr canvas').waitFor()
  const temporaryJoin = new URL(await first.locator('#shareLink').getAttribute('href'), url)
  assert.match(temporaryJoin.hash, /^#join=[a-f0-9]{32}$/)
  assert.equal(temporaryJoin.searchParams.get('q'), 'gated')
  await gatedVisitor.goto(temporaryJoin.href)
  await gatedVisitor.waitForFunction(href => document.getElementById('visitorNav').href === href, temporaryJoin.href)
  assert.equal(await gatedVisitor.locator('#visitorNav').getAttribute('aria-current'), 'page')
  assert.equal(await gatedVisitor.locator('#visitorNav').getAttribute('href'), temporaryJoin.href)
  await gatedVisitor.click('#join')
  await gatedVisitor.locator('#number').getByText('A001').waitFor()
  await first.locator('#shareDialog').getByRole('button', {name:'Close'}).click()

  const directory = page => page.getByRole('navigation', {name:'Main'})
  assert.equal(await directory(first).locator('[aria-current="page"]').textContent(), 'Staff')
  assert.equal(await directory(first).getByRole('link', {name:'Public display'}).getAttribute('href'), url + '/display?q=gated')
  await gatedVisitor.goto(url + '/ticket' + new URL(gatedVisitor.url()).hash)
  await gatedVisitor.locator('#number').getByText('A001').waitFor()
  assert.equal(await directory(gatedVisitor).locator('[aria-current="location"]').textContent(), 'Visitor')
  assert.deepEqual(await directory(gatedVisitor).getByRole('link').evaluateAll(links => links.map(link => link.href)),
    ['/?q=gated', '/display?q=gated', '/staff?q=gated'].map(path => url + path))

  const scopedBoardUrl = new URL(await first.locator('#openDisplay').getAttribute('href'), url)
  const scopedBoard = await newView(scopedBoardUrl.href.slice(url.length), 320)
  await scopedBoard.locator('#displayQr canvas').waitFor()
  const displayLink = directory(scopedBoard).getByRole('link', {name:'Public display'})
  assert.equal(await displayLink.getAttribute('aria-current'), 'page')
  await displayLink.press('Enter')
  assert.equal(scopedBoard.url(), scopedBoardUrl.href)
  await scopedBoard.locator('#displayQr canvas').waitFor()

  for (const fontSize of ['100%', '200%']) {
    await scopedBoard.evaluate(size => { document.documentElement.style.fontSize = size }, fontSize)
    assert.equal(await directory(scopedBoard).getByRole('link').evaluateAll(links => links.every(link => {
      const bounds = link.getBoundingClientRect()
      return bounds.height >= 44 && bounds.left >= 0 && bounds.right <= innerWidth && link.scrollWidth <= link.clientWidth
    })), true)
  }
  await scopedBoard.emulateMedia({forcedColors:'active'})
  assert.equal(await displayLink.evaluate(link => getComputedStyle(link).textDecorationLine), 'underline')
  await scopedBoard.emulateMedia({forcedColors:'none'})
  const staffLink = directory(scopedBoard).getByRole('link', {name:'Staff'})
  await displayLink.focus()
  await scopedBoard.keyboard.press('Tab')
  assert.equal(await staffLink.evaluate(link => link === document.activeElement && getComputedStyle(link).outlineStyle === 'solid'), true)
  await scopedBoard.keyboard.press('Enter')
  await scopedBoard.waitForURL(url + '/staff?q=gated')
  await directory(scopedBoard).getByRole('link', {name:'Visitor'}).click()
  await scopedBoard.waitForURL(url + '/?q=gated')
  if (process.env.PREVIEW) await scopedBoard.screenshot({path:'/tmp/vq-nav-mobile.png'})
  await first.click('#out')
  await first.getByRole('button', {name:'Sign in'}).waitFor()
  console.log('Passed: P1 public display, private walk-in, deferral, two counters, camera and manual arrival, shift totals and pause')
  console.log('Passed: navigation scope, current state, QR continuity, narrow layout and keyboard controls')
} finally {
  await browser.close()
  await app.close()
}
