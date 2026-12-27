import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { chromium } from 'playwright'
import { fixture } from './fixture.js'

const password = randomUUID()
const queues = [
  ['main', 'General service', 'demo-location', 'Central Branch'],
  ['billing', 'Billing', 'demo-location', 'Central Branch'],
  ['support', 'Support', 'annex', 'North Branch']
].map(([id, label, location, locationLabel]) => ({
  id, label, location, locationLabel, company:'demo-company', returnSeconds:120,
  allowJoinWhilePaused:id === 'support',
  counters: [1, 2].map(n => ({id:'counter-' + n, label:'Counter ' + n}))
}))
const app = await fixture({ STAFF_KEY:'', QUEUE_PILOT_CONFIG:JSON.stringify({
  queues, staff:[
    {username:'manager', password, queues:queues.map(item => item.id)},
    {username:'operator', password, queues:['billing']}
  ]
}) })
const browser = await chromium.launch()
const errors = []
try {
  const url = await app.start()
  async function open(path, width = 1366) {
    const page = await browser.newPage({ viewport:{width, height:768} })
    page.setDefaultTimeout(8000)
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(url + path)
    return page
  }
  const staff = await open('/staff')
  async function signIn(username) {
    await staff.fill('#username', username)
    await staff.fill('#key', password)
    await staff.press('#key', 'Enter')
    await staff.locator('#desk').waitFor()
  }
  const state = (page, id, value) => page.locator(id).getByText(value, {exact:true}).waitFor()
  async function settings() {
    await staff.click('#counterMenu')
    await staff.click('#counterSettings')
    await staff.locator('#counterSettingsDialog').waitFor()
  }
  async function selectCounter(n) {
    await staff.click('#staffCounter')
    await staff.click('#counterChoices [data-choice="counter-' + n + '"]')
    await state(staff, '#counterTitle', 'Counter ' + n)
  }
  const capture = async name => {
    if (process.env.PREVIEW) await staff.screenshot({path:'/tmp/vq-ops-' + name + '.png'})
  }
  await signIn('manager')
  const board = await open('/display')
  const visitor = await open('/', 390)
  const waiting = await open('/', 390)
  await waiting.click('#join')
  await state(waiting, '#number', 'A001')
  await state(staff, '#total', '1')
  await capture('desk')
  for (const width of [320, 390, 768, 1024, 1366]) {
    await staff.setViewportSize({width, height:768})
    assert.ok(await staff.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Selector fit at ' + width)
    if (width === 390) await capture('mobile')
  }
  await staff.click('#staffQueue')
  assert.equal(await staff.locator('#queueChoices section').count(), 2)
  const billing = await open('/?q=billing', 390)
  await billing.click('#join')
  await staff.locator('[data-choice="billing"] small').getByText(/1 waiting/).waitFor()
  await capture('picker')
  await staff.fill('#queueSearch', 'xyz')
  await staff.locator('#queueNoMatch').waitFor()
  await staff.fill('#queueSearch', 'bill')
  assert.equal(await staff.locator('#queueChoices button').count(), 1)
  await staff.click('[data-choice="billing"]')
  await state(staff, '#staffQueueName', 'Billing')
  await staff.click('#staffQueue')
  await staff.click('#queueChoices [data-choice="main"]')
  await state(staff, '#staffQueueName', 'General service')
  await settings()
  await staff.fill('#counterReason', 'Staff break')
  await staff.fill('#counterDuration', '5')
  await capture('settings')
  await staff.click('#saveCounterPause')
  await state(staff, '#counterState', 'Paused')
  await staff.click('#staffCounter')
  await staff.locator('#counterChoices').getByText(/Staff break/).waitFor()
  await staff.click('#counterChoices [data-choice="counter-2"]')
  await state(staff, '#counterTitle', 'Counter 2')
  await staff.click('#quickPauseCounter')
  await staff.locator('#confirmDialog').waitFor()
  await staff.keyboard.press('Escape')
  assert.ok(await visitor.locator('#join').isEnabled())
  await settings()
  await staff.click('#toggleCounterOpen')
  await staff.locator('#confirmDescription').getByText(/last|no other|no open/i).waitFor()
  await staff.click('#confirmAction')
  await state(staff, '#counterState', 'Closed')
  await state(visitor, '#homeState', 'Paused')
  await state(board, '#displayState', 'Paused')
  await waiting.locator('#ticketNotice').getByText(/place is saved/).waitFor()
  assert.ok(await staff.locator('#add').isDisabled())
  assert.ok(await visitor.locator('#join').isDisabled())
  assert.ok(await board.locator('#displayQr').isHidden())
  const db = new DatabaseSync(app.database)
  try {
    db.exec("PRAGMA busy_timeout=5000; UPDATE counters SET resumeAt=unixepoch()+2 WHERE reason='Staff break'")
    await state(visitor, '#homeState', 'Open')
    await board.locator('#displayQr canvas').waitFor()
    await waiting.locator('#ticketNotice').waitFor({state:'hidden'})
  } finally { db.close() }
  await settings()
  await staff.click('#toggleCounterOpen')
  await state(staff, '#counterState', 'Available')
  await staff.click('#call')
  await state(waiting, '#status', 'You’ve been called')
  const clock = new DatabaseSync(app.database, {readOnly:true})
  try {
    const remaining = () => clock.prepare(`SELECT returnBy - coalesce(recalledAt,calledAt) AS seconds
      FROM tickets WHERE queueId='main' AND status='called'`).get().seconds
    assert.equal(remaining(), 120)
    await staff.click('#counterMenu')
    await staff.locator('#recallHint').getByText(/2-minute/).waitFor()
    await staff.click('#recall')
    await staff.getByText('Recalled A001.').waitFor()
    assert.equal(remaining(), 120)
  } finally { clock.close() }
  await staff.click('#staffBranch')
  await staff.locator('#branchChoices button').filter({hasText:'North Branch'}).click()
  await state(staff, '#staffQueueName', 'Support')
  const support = await open('/?q=support', 390)
  await staff.click('#quickPauseCounter')
  await state(staff, '#counterState', 'Paused')
  await selectCounter(2)
  await staff.click('#quickPauseCounter')
  await staff.click('#confirmAction')
  await support.locator('#joinIntro').getByText(/break/).waitFor()
  await support.click('#join')
  await state(support, '#number', 'A001')
  await staff.goto(url + '/staff')
  await staff.locator('#desk').waitFor()
  assert.equal(await staff.locator('#accountName').textContent(), 'manager')
  await state(staff, '#staffQueueName', 'Support')
  await staff.click('#profile')
  await staff.click('#out')
  await signIn('operator')
  await staff.locator('#singleQueue').getByText(/Billing/).waitFor()
  assert.ok(await staff.locator('#staffQueue').isHidden())
  assert.deepEqual(errors, [])
  console.log('Passed: grouped live queue selection, access, last-counter warning, breaks, soft closure, automatic resume and return policy')
} finally {
  await browser.close()
  await app.close()
}
