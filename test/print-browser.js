import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { fixture } from './fixture.js'

const app = await fixture()
const browser = await chromium.launch()
try {
  const url = await app.start()
  const page = await browser.newPage()
  page.setDefaultTimeout(8000)
  await page.goto(url + '/staff')
  await page.fill('#key', app.key)
  await page.press('#key', 'Enter')
  await page.locator('#desk').waitFor()
  await page.addScriptTag({ url: url + '/vendor/jsqr.js' })
  await page.evaluate(() => { window.print = () => { window.printRequested = true } })

  async function checkPrint(name, heading, target) {
    await page.locator('#shareQr canvas').waitFor()
    const link = await page.getAttribute('#shareLink', 'href')
    assert.match(link, target)
    await page.click('#printShare')
    assert.ok(await page.evaluate(() => {
      const requested = window.printRequested
      window.printRequested = false
      return requested
    }))
    await page.emulateMedia({media:'print'})
    const paper = page.locator('.paper-ticket')
    assert.equal(await page.innerText('#paperNumber'), heading)
    assert.equal(await page.innerText('#paperLocation'), 'Demo location · Main counter')
    assert.equal(await page.locator('button:visible, a:visible, #desk:visible').count(), 0)
    if (name === 'temporary') assert.match(await page.innerText('#paperNote'), /Valid until/)
    const png = await paper.screenshot({animations:'disabled'})
    const matches = await page.evaluate(async ({ encoded, link }) => {
      const image = await createImageBitmap(new Blob([Uint8Array.from(atob(encoded), c => c.charCodeAt(0))], {type:'image/png'}))
      const canvas = document.createElement('canvas')
      canvas.width = image.width
      canvas.height = image.height
      const context = canvas.getContext('2d')
      context.drawImage(image, 0, 0)
      const { data, width, height } = context.getImageData(0, 0, canvas.width, canvas.height)
      return window.jsQR(data, width, height)?.data === link
    }, { encoded:png.toString('base64'), link })
    assert.ok(matches, name + ' print should scan to the original destination')
    const pdf = await page.pdf({format:'A4', ...(process.env.PREVIEW && {path:'/tmp/vq-print-' + name + '.pdf'})})
    assert.equal(pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)?.length, 1)
    await page.emulateMedia({media:'screen'})
    await page.locator('#copyShare').waitFor()
    return link
  }

  await page.route('**/api/qr', route => route.abort(), {times:1})
  await page.click('#makeJoinCode')
  await page.locator('#shareStatus').getByText(/could not be loaded/).waitFor()
  assert.ok(await page.locator('#printShare').isDisabled())
  assert.ok(await page.locator('#copyShare').isEnabled())
  await page.keyboard.press('Escape')
  await page.click('#makeJoinCode')
  await checkPrint('join', 'Join the queue', /\/$/)
  await page.click('#temporaryQr')
  await checkPrint('temporary', 'Join the queue', /#join=[a-f0-9]{32}$/)
  await page.keyboard.press('Escape')
  await page.click('#add')
  const ticket = await checkPrint('walk-in', 'A001', /\/ticket#[a-f0-9]{64}$/)
  const visitor = await browser.newPage()
  await visitor.goto(ticket)
  await visitor.locator('#number').getByText('A001').waitFor()
  await visitor.reload()
  await visitor.locator('#number').getByText('A001').waitFor()
  assert.equal(await page.innerText('#total'), '1')
  console.log('Passed: one-page walk-in, public and temporary QR prints scan to the correct links')
} finally {
  await browser.close()
  await app.close()
}
