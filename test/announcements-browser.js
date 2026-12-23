import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { fixture } from './fixture.js'

const app = await fixture()
const browser = await chromium.launch()
const errors = []
try {
  const url = await app.start()
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } })
  await context.addInitScript(() => {
    window.spoken = []
    window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text } }
    let busy = false
    Object.defineProperty(window, 'speechSynthesis', { value: Object.assign(new EventTarget(), {
      getVoices: () => [{ name: 'Local voice', lang: 'en-IN', voiceURI: 'local' }],
      cancel() {},
      speak(u) {
        if (busy) throw Error('Overlapping speech')
        busy = true
        spoken.push([u.text, u.volume, u.rate, u.voice?.voiceURI])
        setTimeout(() => { busy = false; u.onend() }, 80)
      }
    }) })
  })
  const open = async path => {
    const page = await context.newPage()
    page.setDefaultTimeout(6000)
    page.on('pageerror', e => errors.push(e.message))
    await page.goto(url + path)
    return page
  }
  const staff = await open('/staff')
  await staff.fill('#key', app.key)
  await staff.press('#key', 'Enter')
  const settings = async () => {
    await staff.click('#serviceControls')
    await staff.click('#voiceSettings')
  }
  await settings()
  assert.equal(await staff.inputValue('#voiceName'), 'offline')
  assert.equal(await staff.innerText('#voiceName option:checked'), 'Heart · English (offline)')
  await staff.selectOption('#voiceName', 'local')
  await staff.locator('#voiceVolume').fill('60')
  await staff.locator('#voiceRate').fill('105')
  await staff.uncheck('#voiceChime')
  if (process.env.PREVIEW) await staff.locator('#voiceDialog').screenshot({path:'/tmp/vq4-settings.png'})
  await staff.click('#voiceTest')
  await staff.locator('#voiceTest:enabled').waitFor()
  await staff.click('#saveVoice')
  const visitor = await browser.newPage()
  await visitor.goto(url)
  await visitor.click('#join')
  await visitor.locator('#ticketAlerts').waitFor()
  if (process.env.PREVIEW) {
    await visitor.click('#ticketAlerts')
    await visitor.locator('#ticketAlertDialog').screenshot({path:'/tmp/vq4-visitor.png'})
    await visitor.keyboard.press('Escape')
  }
  await staff.click('#call')
  const waitForSpeech = (page, n) => page.waitForFunction(n => spoken.length === n, n)
  await waitForSpeech(staff, 2)
  assert.deepEqual(await staff.evaluate(() => spoken[1]), [
    'Ticket number A zero zero one, please proceed to Counter 1.', .6, 1.05, 'local'
  ])
  await visitor.locator('#arrivalCode').waitFor()
  const code = await visitor.innerText('#arrivalCode')
  await staff.click('#announceAgain')
  await waitForSpeech(staff, 3)
  assert.equal(await visitor.innerText('#arrivalCode'), code)
  await staff.click('#counterMenu')
  await staff.click('#recall')
  await waitForSpeech(staff, 4)
  await staff.click('#arrive')
  await staff.locator('#announceAgain').waitFor({state:'hidden'})
  await staff.click('#complete')
  const displays = [await open('/display'), await open('/display')]
  for (const page of displays) {
    await page.click('#displayVoice')
    assert.equal(await page.inputValue('#voiceName'), 'offline')
    await page.selectOption('#voiceName', 'local')
    await page.check('#voiceAuto')
    await page.uncheck('#voiceChime')
    await page.click('#saveVoice')
  }
  await settings()
  await staff.selectOption('#voiceOutput', 'display')
  await staff.click('#saveVoice')
  await staff.click('#add')
  await staff.locator('#shareDialog').waitFor()
  await staff.keyboard.press('Escape')
  await staff.click('#call')
  async function countDisplay() {
    return (await Promise.all(displays.map(page => page.evaluate(() => spoken.length)))).reduce((a,b) => a+b)
  }
  async function checkCount(n) {
    for (let i = 0; i < 50 && await countDisplay() < n; i++) await new Promise(resolve => setTimeout(resolve, 100))
    assert.equal(await countDisplay(), n)
    assert.equal(await staff.evaluate(() => spoken.length), 4)
  }
  await checkCount(1)
  await staff.click('#announceAgain')
  await checkCount(2)
  await staff.click('#counterMenu')
  await staff.click('#recall')
  await checkCount(3)
  await settings()
  await staff.uncheck('#voiceAuto')
  await staff.click('#saveVoice')
  await staff.click('#arrive')
  await staff.click('#complete')
  await staff.click('#add')
  await staff.locator('#shareDialog').waitFor()
  await staff.keyboard.press('Escape')
  await staff.click('#call')
  await displays[0].locator('#displayCalls').getByText('A003').waitFor()
  await checkCount(3)
  await staff.click('#announceAgain')
  await checkCount(4)
  assert.deepEqual(errors, [])
  console.log('Passed: Heart default, system voice, preferences, replay, recall, display routing, duplicate tabs and manual-only calls')
} finally {
  await browser.close()
  await app.close()
}
