import assert from 'node:assert/strict'
import jsQR from 'jsqr'
import { chromium } from 'playwright'
import { fixture } from './fixture.js'

const f = await fixture()
const browser = await chromium.launch()

async function verifyPrint(page, format, expectedLink) {
  const dialog = page.locator('#shareDialog')
  await dialog.locator('#shareQr canvas').waitFor()
  await page.emulateMedia({ media: 'print' })
  try {
    assert.equal(await dialog.getAttribute('data-format'), format)
    assert.equal(await page.getByRole('navigation').isVisible(), false)
    assert.equal(await dialog.locator('#copyShare').isVisible(), false)
    assert.equal(await dialog.locator('#shareLocation').textContent(), 'Demo location')
    const { pixels, width, height } = await dialog.locator('canvas').evaluate(canvas => {
      const size = Math.round(canvas.getBoundingClientRect().width)
      const preview = document.createElement('canvas')
      preview.width = preview.height = size
      const context = preview.getContext('2d')
      context.drawImage(canvas, 0, 0, size, size)
      return { width: size, height: size, pixels: [...context.getImageData(0, 0, size, size).data] }
    })
    const qr = jsQR(Uint8ClampedArray.from(pixels), width, height)
    assert.equal(qr?.data, expectedLink)
    if (process.env.PREVIEW) await page.pdf({ path: '/tmp/vq-p2-' + format + '.pdf', format: 'A4' })
    return width
  } finally {
    await page.emulateMedia({ media: 'screen' })
    await dialog.getByRole('button', { name: 'Close', exact: true }).click()
  }
}

async function reviewWorkspace(page, state) {
  for (const width of [390, 1200]) {
    await page.setViewportSize({ width, height: 900 })
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    assert.equal(await page.locator('#call').isVisible(), true)
    assert.equal(await page.locator('#emptyCounter').isVisible(), true)
    if (process.env.PREVIEW) await page.screenshot({ path: `/tmp/vq-p2-staff-${state}-${width}.png`, fullPage: true })
  }
}

try {
  const origin = await f.start()
  const staff = await browser.newPage({ viewport: { width: 1200, height: 900 } })
  const visitor = await browser.newPage({ viewport: { width: 390, height: 844 } })
  const errors = []
  staff.on('pageerror', error => errors.push(error.message))
  await staff.goto(origin + '/staff')
  await staff.fill('#key', f.key)
  await staff.getByRole('button', { name: 'Sign in' }).click()
  await staff.locator('#staffOperations').waitFor()
  const aligned = () => staff.evaluate(() => {
    const first = document.querySelector('#staffQueue').getBoundingClientRect()
    const second = document.querySelector('#staffCounter').getBoundingClientRect()
    return { sameRow: first.top === second.top, stacked: second.top > first.bottom, overflow: document.documentElement.scrollWidth > innerWidth }
  })
  assert.deepEqual(await aligned(), { sameRow: true, stacked: false, overflow: false })
  await staff.setViewportSize({ width: 390, height: 844 })
  assert.deepEqual(await aligned(), { sameRow: false, stacked: true, overflow: false })
  await staff.locator('#staffCounter').press('ArrowDown')
  await staff.getByRole('heading', { name: 'At Counter 2' }).waitFor()
  await staff.locator('#staffCounter').press('ArrowUp')
  await staff.getByRole('heading', { name: 'At Counter 1' }).waitFor()
  await reviewWorkspace(staff, 'empty')

  await staff.getByRole('button', { name: 'Preview entry sign' }).click()
  await staff.locator('#shareDescription').getByText(/Scan with your phone camera/).waitFor()
  assert.equal(await staff.locator('#shareExpiry').isVisible(), false)
  const signWidth = await verifyPrint(staff, 'sign', origin + '/')

  await staff.getByText('Waiting capacity', { exact: true }).click()
  await staff.getByLabel('Maximum waiting tickets').fill('1')
  await staff.getByRole('button', { name: 'Save capacity' }).click()
  await staff.getByText('0 of 1 waiting places used.').waitFor()
  await staff.getByRole('button', { name: 'Add walk-in' }).click()
  await staff.getByText('1 of 1 waiting places used.').waitFor()
  assert.equal(await staff.locator('#add').isDisabled(), true)
  await reviewWorkspace(staff, 'one-waiting')
  await staff.getByRole('button', { name: 'Share walk-in A001' }).click()
  const oldLink = await staff.locator('#shareLink').getAttribute('href')
  await staff.locator('#shareNumber').getByText('A001', { exact: true }).waitFor()
  assert.ok(await verifyPrint(staff, 'slip', oldLink) < signWidth)

  await staff.getByText('Replace a walk-in tracking link', { exact: true }).click()
  await staff.getByLabel('Walk-in ticket', { exact: true }).selectOption({ label: 'A001' })
  await staff.getByRole('button', { name: 'Verify and replace link' }).click()
  const reissue = staff.getByRole('dialog', { name: 'Replace link for A001' })
  const replace = reissue.getByRole('button', { name: 'Replace link', exact: true })
  await replace.click()
  assert.equal(await reissue.getByRole('checkbox').evaluate(element => element.validity.valueMissing), true)
  await reissue.getByRole('checkbox').check()
  await staff.route('**/api/staff/walk-in/reissue', async route => {
    assert.equal((await route.fetch()).status(), 200)
    await route.abort()
  }, { times: 1 })
  await replace.click()
  await reissue.getByRole('alert').getByText(/Could not confirm/).waitFor()
  await replace.click()
  await staff.getByText('Tracking link replaced for A001.').waitFor()
  await staff.getByRole('button', { name: 'Share walk-in A001' }).click()
  const newLink = await staff.locator('#shareLink').getAttribute('href')
  assert.notEqual(oldLink, newLink)
  await staff.getByRole('button', { name: 'Close', exact: true }).click()
  await visitor.goto(oldLink)
  await visitor.getByText('Ticket link unavailable').waitFor()
  await visitor.goto(newLink)
  await visitor.locator('#position').getByText('0 ahead of you', { exact: true }).waitFor()

  await staff.getByRole('button', { name: 'Close intake', exact: true }).click()
  await staff.getByRole('dialog', { name: 'Close intake' }).getByLabel('Message for visitors (optional)').fill('Returns tomorrow at 9 am')
  await staff.locator('#confirmIntake').click()
  await staff.locator('#intakeStatus').getByText(/Intake closed/).waitFor()
  await staff.getByText('1 waiting and 0 active across the queue.').waitFor()
  assert.equal(await staff.getByRole('button', { name: 'End service', exact: true }).isDisabled(), true)
  assert.equal(await staff.locator('#add').isDisabled(), true)
  await staff.locator('#call').click()
  await staff.locator('#recallHint').getByText(/replaces the arrival code/).waitFor()
  await visitor.locator('#position').getByText(/go to Counter 1/).waitFor()
  await visitor.locator('#arrivalCode').getByText(/^\d{8}$/).waitFor()
  const originalArrival = await visitor.locator('#arrivalCode').textContent()
  await staff.getByRole('button', { name: 'Transfer to another counter' }).click()
  const transfer = staff.getByRole('dialog', { name: 'Transfer A001' })
  await transfer.getByLabel('Destination counter').selectOption('counter-2')
  await staff.route('**/api/staff/transfer', async route => {
    assert.equal((await route.fetch()).status(), 200)
    await route.abort()
  }, { times: 1 })
  await transfer.getByRole('button', { name: 'Transfer ticket' }).click()
  await transfer.getByRole('alert').getByText(/Could not confirm/).waitFor()
  await transfer.getByRole('button', { name: 'Transfer ticket' }).click()
  await staff.getByText('Transferred A001 to Counter 2.').waitFor()
  await visitor.locator('#position').getByText(/go to Counter 2/).waitFor()
  assert.notEqual(await visitor.locator('#arrivalCode').textContent(), originalArrival)

  await staff.getByText('0 waiting and 1 active across the queue.').waitFor()
  assert.equal(await staff.getByRole('button', { name: 'End service', exact: true }).isDisabled(), true)
  await staff.getByLabel('Serving from').selectOption('counter-2')
  await staff.getByRole('button', { name: 'Mark arrived', exact: true }).click()
  await staff.getByRole('button', { name: 'Complete', exact: true }).click()
  await staff.getByRole('button', { name: 'End service', exact: true }).click()
  await staff.locator('#confirmIntake').click()
  await staff.locator('#intakeStatus').getByText(/Service ended/).waitFor()
  await visitor.getByRole('heading', { name: 'Visit complete' }).waitFor()
  await staff.getByRole('button', { name: 'Open intake' }).click()
  await staff.locator('#intakeStatus').getByText('Accepting new tickets.').waitFor()
  assert.equal(await staff.locator('#add').isEnabled(), true)
  await staff.getByLabel('Maximum waiting tickets').clear()
  await staff.getByRole('button', { name: 'Save capacity' }).click()
  await staff.getByText('Waiting capacity is unlimited.').waitFor()
  for (let count = 1; count <= 8; count++) {
    await staff.getByRole('button', { name: 'Add walk-in' }).click()
    await staff.locator('#total').getByText(String(count), { exact: true }).waitFor()
  }
  await reviewWorkspace(staff, 'busy')
  await staff.locator('#line').focus()
  await staff.locator('#line').press('End')
  await staff.waitForFunction(() => document.getElementById('line').scrollTop > 0)
  assert.deepEqual(errors, [])
  console.log('Passed: selector alignment, print layouts, capacity, walk-in link replacement, transfer, and intake lifecycle')
} finally {
  await browser.close()
  await f.close()
}
