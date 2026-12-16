import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { fixture } from './fixture.js'

const f = await fixture()
const browser = await chromium.launch()
const errors = []
async function session(path, mobile = false) {
  const page = await browser.newPage({
    viewport: mobile ? {width:390,height:844} : {width:1200,height:900},
    permissions:['clipboard-read','clipboard-write']
  })
  page.setDefaultTimeout(7000)
  page.on('pageerror', e => errors.push(e.message))
  await page.goto(path)
  return page
}
try {
  const url = await f.start()
  const staff = await session(url + '/staff')
  await staff.fill('#key', f.key)
  await staff.click('#login button')
  const visitor = await session(url, true)
  await visitor.locator('#count').getByText('0').waitFor()
  if (process.env.PREVIEW) await visitor.screenshot({path:'/tmp/vq-home.png'})
  await visitor.click('#join')
  await visitor.getByText('You’re next').waitFor()
  await visitor.click('#copy')
  await visitor.getByText('Link copied').waitFor()
  const link = await visitor.evaluate(() => navigator.clipboard.readText())
  assert.ok(link === visitor.url() && link.startsWith(url + '/ticket#'))
  await visitor.context().close()
  await staff.getByText('Call next · A001').waitFor()
  await staff.route('**/api/staff/queue', route => route.abort())
  await staff.click('#add')
  await staff.getByText('Walk-in added. Give the visitor A002.').waitFor()
  await staff.locator('#add:enabled').waitFor()
  assert.equal(await staff.textContent('#error'), '', 'A saved walk-in should never prompt a retry')
  await staff.getByText('Saved. Refreshing the waiting list…').waitFor()
  await staff.unroute('**/api/staff/queue')
  await staff.locator('#total').getByText('2').waitFor()
  const recovered = await session(link, true)
  await recovered.getByText('0 ahead of you').waitFor()
  await recovered.getByText('A001', {exact:true}).waitFor()
  await staff.click('#call')
  await recovered.getByText('You’ve been called').waitFor()
  await staff.getByText('Call next · A002').waitFor()
  assert.equal(await staff.textContent('#called'), 'A001')
  await recovered.reload()
  await recovered.getByText('You’ve been called').waitFor()
  await staff.click('#call')
  await staff.getByText('No one is waiting.').waitFor()
  await recovered.getByText('Now calling · A002').waitFor()
  assert.equal(await recovered.textContent('#number'), 'A001')
  assert.deepEqual(errors, [])
  console.log('Passed: visitor, staff, private recovery, live calls and empty queue')
} finally {
  await browser.close()
  await f.close()
}
