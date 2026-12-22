import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { fixture } from './fixture.js'

const app = await fixture()
const browser = await chromium.launch()
const errors = []

async function openSettings(url, brokenEngine) {
  const staff = await browser.newPage()
  staff.setDefaultTimeout(12000)
  staff.on('pageerror', error => errors.push(error.message))
  await staff.addInitScript(broken => {
    window.attempts = 0
    if (broken) window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text } }
    const engine = Object.assign(new EventTarget(), {
      getVoices: () => [{ name: 'Unavailable voice', voiceURI: 'broken', lang: 'en-US' }],
      cancel() {},
      speak(utterance) {
        window.attempts++
        queueMicrotask(() => utterance.onerror({ error: 'synthesis-failed' }))
      }
    })
    Object.defineProperty(window, 'speechSynthesis', { value: broken ? engine : undefined })
    window.played = []
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (...args) {
      const samples = this.buffer.getChannelData(0)
      let energy = 0, hash = 0
      for (const sample of samples) {
        energy += sample * sample
        hash = Math.imul(hash, 31) + Math.round(sample * 32767)
      }
      const clip = { duration: this.buffer.duration, rms: Math.sqrt(energy / samples.length), hash, ended: false }
      this.addEventListener('ended', () => { clip.ended = true })
      start.apply(this, args)
      window.played.push(clip)
    }
  }, brokenEngine)
  await staff.goto(url + '/staff')
  await staff.fill('#key', app.key)
  await staff.press('#key', 'Enter')
  await staff.click('#serviceControls')
  await staff.click('#voiceSettings')
  await staff.uncheck('#voiceChime')
  return staff
}

async function playback(page, count) {
  await page.waitForFunction(n => window.played[n - 1]?.ended, count)
  const clips = await page.evaluate(() => window.played)
  assert.equal(clips.length, count)
  const clip = clips.at(-1)
  assert.ok(clip.duration > 0.5 && clip.rms > 0.001, 'Expected non-silent speech')
  return clip
}

try {
  const url = await app.start()
  const staff = await openSettings(url, false)
  await staff.click('#voiceTest')
  const test = await playback(staff, 1)
  await staff.selectOption('#voiceName', 'offline')
  await staff.check('#voiceAuto')
  await staff.click('#saveVoice')
  await staff.click('#add')
  await staff.click('#shareDialog [data-close]')
  await staff.click('#call')
  const call = await playback(staff, 2)
  assert.notEqual(call.hash, test.hash)
  await staff.click('#announceAgain')
  assert.deepEqual(await playback(staff, 3), call)
  await staff.close()

  const fallback = await openSettings(url, true)
  await fallback.selectOption('#voiceName', 'broken')
  await fallback.click('#voiceTest')
  await playback(fallback, 1)
  assert.equal(await fallback.evaluate(() => window.attempts), 1)
  await fallback.locator('#voiceTest:enabled').waitFor()
  assert.doesNotMatch(await fallback.innerText('#voiceMessage'), /voice unavailable/i)
  assert.deepEqual(errors, [])
  console.log('Passed: real Web Audio test, automatic call and replay without speech synthesis, failed native voice fallback')
} finally {
  await browser.close()
  await app.close()
}
