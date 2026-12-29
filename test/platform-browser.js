import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { chromium } from 'playwright'
import { fixture } from './fixture.js'

const password = () => randomBytes(20).toString('hex')
const pilot = {
  queues: ['sales', 'returns'].map(id => ({
    id, company: 'north', location: 'central', locationLabel: 'Central Branch',
    label: id === 'sales' ? 'Sales' : 'Returns', counters: [{ id: 'desk', label: 'Counter 1' }]
  })),
  staff: [{ username: 'clerk', password: password(), queues: ['sales'] }]
}
const app = await fixture({ STAFF_KEY: '', QUEUE_PILOT_CONFIG: JSON.stringify(pilot) })
const browser = await chromium.launch()
const errors = []
async function page() {
  const tab = await browser.newPage()
  tab.setDefaultTimeout(8000)
  tab.on('pageerror', error => errors.push(error.message))
  return tab
}
try {
  const url = await app.start()
  const admin = await page()
  const pass = password()
  const firstLink = readFileSync(app.database + '.admin-setup.txt', 'utf8').trim()
  await admin.goto(url + '/admin')
  await admin.locator('#productPassword').waitFor()
  assert.ok(await admin.locator('#productConfirm').isHidden())
  assert.ok(await admin.locator('#productDesk').isHidden())
  await admin.goto(firstLink)
  await admin.fill('#productUsername', 'operator')
  assert.equal(admin.url(), url + '/admin')
  await admin.fill('#productPassword', pass)
  await admin.fill('#productConfirm', pass)
  await admin.click('#productSubmit')
  await admin.locator('#productConfirm').waitFor({ state: 'hidden' })
  await admin.fill('#productUsername', 'operator')
  await admin.fill('#productPassword', pass)
  await admin.click('#productSubmit')
  await admin.locator('#productDesk').waitFor()
  await admin.reload()
  await admin.locator('#productDesk').waitFor()
  assert.ok(await admin.evaluate(() => !document.cookie && !localStorage.length))
  async function invitation() {
    await admin.locator('#inviteDialog').waitFor()
    const link = await admin.inputValue('#inviteLink')
    assert.ok(link.startsWith(url + '/setup#') && new URL(link).hash.length === 65)
    await admin.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: url })
    await admin.click('#copyInvite')
    await admin.locator('#copyInviteStatus').getByText('Link copied.').waitFor()
    assert.ok(await admin.evaluate(async expected => (await navigator.clipboard.readText()) === expected, link))
    await admin.click('#inviteDialog [data-close]')
    await admin.waitForFunction(() => !document.getElementById('inviteLink').value)
    return link
  }
  await admin.click('#newCompany')
  await admin.fill('#newCompanyName', 'South Clinic')
  await admin.fill('#newCompanyId', 'south')
  await admin.fill('#newUsername', 'south.manager')
  await admin.click('#saveAccount')
  const original = await invitation()
  const row = name => admin.locator('#productAccounts [data-user="' + name + '"]')
  const action = (name, label) => row(name).getByRole('button', { name: label }).click()
  await action('south.manager', 'Reissue link')
  await admin.click('#confirmAction')
  const link = await invitation()
  assert.notEqual(link, original)
  async function activate(link, user) {
    const tab = await page()
    const secret = password()
    await tab.goto(link)
    await tab.fill('#setupPassword', secret)
    await tab.fill('#setupConfirm', secret)
    await tab.click('#finishSetup')
    await tab.click('#setupDone a')
    await tab.fill('#username', user)
    await tab.fill('#key', secret)
    await tab.click('#login button')
    return tab
  }
  const company = await activate(link, 'south.manager')
  await company.locator('#settingsLayout').waitFor()
  assert.equal(await company.innerText('#companyName'), 'South Clinic')
  await company.goto(url + '/admin')
  await company.locator('#returnToStaff').waitFor()
  assert.ok(await company.locator('#productDesk').isHidden())
  await admin.reload()
  await admin.fill('#companySearch', 'no match')
  await admin.locator('#companyNotFound').waitFor()
  assert.ok(await admin.locator('#companyDetail').isHidden())
  await admin.fill('#companySearch', 'north')
  await admin.click('#companyChoices [data-choice="north"]')
  await admin.click('#newAdmin')
  await admin.fill('#newUsername', 'north.manager')
  await admin.click('#saveAccount')
  await invitation()
  await admin.click('#newStaff')
  await admin.fill('#newUsername', 'alex')
  const assignment = id => admin.locator('#accountQueues input[value="' + id + '"]')
  await assignment('sales').check()
  await assignment('returns').uncheck()
  await admin.click('#saveAccount')
  const staff = await activate(await invitation(), 'alex')
  await staff.locator('#desk').waitFor()
  assert.equal(await staff.getAttribute('#visitorView', 'href'), url + '/?q=sales')
  await admin.reload()
  await admin.click('#companyChoices [data-choice="north"]')
  await admin.fill('#userSearch', 'alex')
  assert.equal(await admin.locator('#productAccounts article').count(), 1)
  await action('alex', 'Change queues')
  await assignment('sales').uncheck()
  await assignment('returns').check()
  await admin.click('#saveAccount')
  await staff.locator('#login').waitFor()
  for (const width of [1280, 390, 320]) {
    await admin.setViewportSize({ width, height: 860 })
    assert.ok(await admin.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    if (process.env.PREVIEW) await admin.screenshot({ path: '/tmp/vq-platform-' + width + '.png', fullPage: true })
  }
  await action('alex', 'Disable')
  await admin.keyboard.press('Escape')
  await row('alex').getByText('Active', { exact: true }).waitFor()
  await action('alex', 'Disable')
  await admin.click('#confirmAction')
  await row('alex').getByText(/disabled/i).waitFor()
  await admin.click('#profile')
  await admin.click('#out')
  await admin.locator('#productPassword').waitFor()
  await admin.reload()
  await admin.locator('#productPassword').waitFor()
  assert.ok(await admin.locator('#productDesk').isHidden())
  assert.deepEqual(errors, [])
  console.log('Passed: product admin setup, companies, invitations, staff assignment, session revocation and sign-out')
} finally {
  await browser.close()
  await app.close()
}
