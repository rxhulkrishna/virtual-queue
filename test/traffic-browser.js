import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { fixture } from './fixture.js'

const app = await fixture()
const browser = await chromium.launch()
try {
  const url = await app.start()
  const requests = []
  async function open(path) {
    const page = await browser.newPage()
    page.setDefaultTimeout(8000)
    page.on('request', request => {
      const route = new URL(request.url()).pathname
      if (route.startsWith('/api/')) requests.push(route)
    })
    await page.goto(url + path)
    return page
  }
  const ticket = await open('/')
  await ticket.click('#join')
  await ticket.getByRole('heading', { name: 'You’re next', exact: true }).waitFor()
  const home = await open('/')
  await home.locator('#count').getByText('1').waitFor()
  const display = await open('/display')
  await display.locator('#displayWaiting').getByText('1 person waiting').waitFor()
  const staff = await open('/staff')
  await staff.fill('#key', app.key)
  await staff.press('#key', 'Enter')
  await staff.getByText('Call next · A001').waitFor()
  await staff.waitForTimeout(650)
  const loginReads = requests.filter(path => path === '/api/staff/queue').length
  requests.length = 0
  await staff.waitForTimeout(6200)
  console.log('Dashboard reads on login:', loginReads, 'Idle API requests in 6.2 seconds:', requests.length,
    Object.fromEntries([...new Set(requests)].map(path => [path, requests.filter(p => p === path).length])))
  assert.equal(loginReads, 1)
  assert.equal(requests.length, 0)
  await staff.click('#call')
  await ticket.getByRole('heading', { name: 'You’ve been called', exact: true }).waitFor()
  await display.getByText('A001', {exact:true}).waitFor()
  await home.locator('#count').getByText('0').waitFor()
  await staff.locator('#activeNumber').getByText('A001').waitFor()
  await staff.waitForTimeout(550)
  assert.equal(requests.filter(path => path === '/api/staff/queue').length, 1, 'One refresh per staff call')
  assert.equal(requests.filter(path => path === '/api/staff/call').length, 1)
} finally {
  await browser.close()
  await app.close()
}
