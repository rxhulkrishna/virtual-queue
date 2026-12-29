import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { chromium } from 'playwright'
import { fixture } from './fixture.js'

const app = await fixture({ STAFF_KEY: '', QUEUE_PILOT_CONFIG: '' })
const browser = await chromium.launch()
const errors = []
const operator = (...args) => execFileSync(process.execPath, ['backend/operator.js', ...args], {
  encoding: 'utf8', env: { ...process.env, QUEUE_DB: app.database, QUEUE_PILOT_CONFIG: '' }
}).trim().split('#')[1]
async function open() {
  const page = await browser.newPage()
  page.setDefaultTimeout(8000)
  page.on('pageerror', error => errors.push(error.message))
  return page
}
try {
  const token = operator('company', 'north', 'North Clinic', 'manager')
  const url = await app.start()
  async function activate(token, username) {
    const page = await open()
    const password = randomBytes(24).toString('hex')
    await page.goto(url + '/setup#' + token)
    await page.fill('#setupPassword', password)
    assert.equal(page.url(), url + '/setup')
    await page.fill('#setupConfirm', password)
    await page.click('#finishSetup')
    await page.locator('#setupUsername').getByText(username).waitFor()
    await page.click('#setupDone a')
    assert.ok(await page.locator('#staffNav').isHidden())
    await page.fill('#username', username)
    await page.fill('#key', password)
    await page.click('#login button[type=submit]')
    return page
  }

  const admin = await activate(token, 'manager')
  await admin.locator('#settingsLayout').waitFor()
  await admin.setViewportSize({ width: 1366, height: 768 })
  async function add(kind, label, id) {
    await admin.click('#guideNext')
    assert.equal(await admin.innerText('#settingTitle'), 'Add ' + kind.toLowerCase())
    await admin.fill('#settingLabel', label)
    await admin.fill('#settingId', id)
    if (kind === 'Queue') {
      if (process.env.PREVIEW) await admin.screenshot({ path: '/tmp/vq-form.png' })
      assert.ok(await admin.locator('#settingDialog').evaluate(d => d.scrollHeight <= d.clientHeight))
      await admin.fill('#settingPrefix', 'N')
      await admin.fill('#settingCapacity', '5')
      await admin.fill('#settingSeconds', '210')
      await admin.check('#settingCounters input[value="window"]')
    }
    await admin.click('#saveSetting')
    await admin.locator('#settingDialog').waitFor({ state: 'hidden' })
  }
  await add('Location', 'Central Branch', 'central')
  await add('Counter', 'Counter 1', 'window')
  await add('Queue', 'General service', 'north-general')
  await admin.click('#guideSkip')
  await admin.getByText('Your queue is ready').waitFor()
  await admin.click('#sectionNav [data-section=queues]')
  await admin.getByRole('button', { name: 'Edit General service' }).click()
  assert.equal(await admin.inputValue('#settingCapacity'), '5')
  assert.ok(await admin.locator('#settingId').evaluate(field => field.readOnly))
  await admin.fill('#settingSeconds', '240')
  await admin.click('#saveSetting')
  await admin.locator('#settingDialog').waitFor({ state: 'hidden' })
  for (const name of ['Archive', 'Restore']) {
    await admin.locator('#queueRows').getByText(name, { exact: true }).click()
    await admin.click('#confirmAction')
    await admin.locator('#queueRows').getByRole('button', { name, exact: true }).waitFor({ state: 'hidden' })
  }
  await admin.reload()
  await admin.locator('#queueRows h4').getByText('General service').waitFor()
  for (const width of [1280, 390, 320]) {
    await admin.setViewportSize({ width, height: 820 })
    assert.ok(await admin.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    if (process.env.PREVIEW) await admin.screenshot({ path: '/tmp/vq-settings-' + width + '.png', fullPage: true })
  }
  await admin.setViewportSize({ width: 1280, height: 800 })
  await admin.locator('#queueRows').getByText('Join QR').click()
  await admin.locator('#shareQr canvas').waitFor()
  await admin.addScriptTag({ url: url + '/vendor/jsqr.js' })
  const join = await admin.locator('#shareQr canvas').evaluate(canvas => {
    const { width, height } = canvas
    const { data } = canvas.getContext('2d').getImageData(0, 0, width, height)
    return window.jsQR(data, width, height)?.data
  })
  assert.equal(join, url + '/?q=north-general')
  await admin.emulateMedia({ media: 'print' })
  assert.equal(await admin.innerText('#paperLabel'), 'North Clinic')
  assert.equal(await admin.locator('#paperLogo').count(), 0)
  assert.equal(await admin.innerText('#paperLocation'), 'Central Branch · General service')
  assert.ok(await admin.locator('#settingsLayout').isHidden())
  await admin.emulateMedia({ media: 'screen' })
  await admin.keyboard.press('Escape')
  await admin.click('#switch')
  await admin.locator('#desk').waitFor()
  assert.ok(await admin.locator('#settingsLink').isVisible())
  const visitor = await open()
  await visitor.goto(join)
  assert.equal(await visitor.locator('#staffNav').count(), 0)
  await visitor.click('#join')
  await visitor.locator('#number').getByText('N001').waitFor()
  const staff = await activate(operator('staff', 'north', 'clerk', 'north-general'), 'clerk')
  await staff.locator('#desk').waitFor()
  assert.ok(await staff.locator('#settingsLink').isHidden())
  assert.equal(await staff.getAttribute('#visitorView', 'href'), join)
  const display = await open()
  await display.goto(await staff.getAttribute('#publicDisplay', 'href'))
  await staff.click('#call')
  await visitor.getByRole('heading', { name: 'You’ve been called' }).waitFor()
  await display.locator('#display').getByText('N001').first().waitFor()
  for (const page of [display, visitor]) assert.equal(await page.locator('#staffNav').count(), 0)
  await staff.goto(url + '/settings')
  await staff.waitForURL(url + '/staff')
  await staff.locator('#desk').waitFor()
  assert.deepEqual(errors, [])
  console.log('Passed: company setup, admin editing, printed QR destination, staff access, visitor and public call')
} finally {
  await browser.close()
  await app.close()
}
