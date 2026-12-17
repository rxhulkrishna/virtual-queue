import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { chromium } from 'playwright'
import { fixture } from './fixture.js'

const adminPassword = randomUUID()
const operatorPassword = randomUUID()
const f = await fixture({ QUEUE_PILOT_CONFIG: JSON.stringify({
  queues: [{ id: 'main', company: 'demo-company', location: 'demo-location', locationLabel: 'Main library',
    label: 'Main desk', counters: [{ id: 'counter-1', label: 'Counter 1' }] }],
  staff: [{ username: 'admin', password: adminPassword, queues: ['main'], adminCompany: 'demo-company' }]
}) })
const browser = await chromium.launch()

try {
  const url = await f.start()
  const admin = await browser.newPage({ permissions: ['clipboard-read', 'clipboard-write'] })
  const operator = await browser.newPage({ viewport: { width: 390, height: 844 } })
  const errors = []
  for (const page of [admin, operator]) {
    page.setDefaultTimeout(10000)
    page.on('pageerror', error => errors.push(error.message))
  }
  await admin.goto(url + '/staff')
  await admin.fill('#username', 'admin')
  await admin.fill('#key', adminPassword)
  await admin.getByRole('button', { name: 'Sign in' }).click()
  await admin.locator('#companySetup > summary').click()
  await admin.getByRole('heading', { name: 'Create a service queue' }).waitFor()
  if (process.env.PREVIEW) await admin.locator('#companySetup').screenshot({ path: '/tmp/vq-p2-company.png', animations: 'disabled' })
  await admin.locator('#companyLocation').selectOption({ label: 'Add a location' })
  await admin.fill('#companyLocationLabel', 'East library')
  await admin.fill('#companyLocationId', 'east-library')
  await admin.fill('#companyQueueLabel', 'Returns')
  await admin.fill('#companyQueueId', 'returns')
  await admin.fill('#companyCounters', 'Counter 1\nCounter 2')
  await admin.getByRole('button', { name: 'Create queue' }).click()
  await admin.getByText('Queue created. Select Returns in the dashboard to manage it.').waitFor()
  assert.equal(await admin.locator('#staffQueue option[value="returns"]').count(), 1)

  await admin.fill('#inviteUsername', 'returns-operator')
  await admin.getByRole('checkbox', { name: 'East library / Returns' }).check()
  await admin.getByRole('button', { name: 'Create invitation' }).click()
  const invitation = admin.getByLabel('Private invitation link')
  await invitation.waitFor()
  const link = await invitation.inputValue()
  assert.match(new URL(link).hash, /^#invite=[a-f0-9]{64}$/)
  await admin.getByRole('button', { name: 'Copy invitation' }).click()
  assert.equal(await admin.evaluate(() => navigator.clipboard.readText()), link)

  await operator.goto(url + '/staff')
  await operator.goto(link)
  await operator.getByRole('heading', { name: 'Activate staff account' }).waitFor()
  await operator.fill('#activationPassword', operatorPassword)
  await operator.getByRole('button', { name: 'Activate staff account' }).click()
  await operator.getByText('Staff account activated. Sign in to continue.').waitFor()
  assert.equal(new URL(operator.url()).hash, '')
  assert.equal(await operator.inputValue('#username'), 'returns-operator')
  await operator.fill('#key', operatorPassword)
  await operator.getByRole('button', { name: 'Sign in' }).click()
  await operator.locator('#staffQueue').getByText(/Returns/).waitFor({ state: 'attached' })
  assert.equal(await operator.locator('#staffQueue option').count(), 1)
  assert.equal(await operator.locator('#companySetup').isVisible(), false)
  await operator.getByRole('button', { name: 'Add walk-in' }).click()
  await operator.locator('#call:enabled').click()
  await operator.locator('#activeNumber').getByText('A001', { exact: true }).waitFor()
  assert.deepEqual(errors, [])
  console.log('Passed: company queue creation, scoped invitation, activation and invited staff call')
} finally {
  await browser.close()
  await f.close()
}
