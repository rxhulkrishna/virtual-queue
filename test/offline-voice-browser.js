import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { fixture } from './fixture.js'

const app = await fixture()
const browser = await chromium.launch()
const errors = []

async function openSettings(url, brokenEngine, key = app.key) {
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
    window.describeClip = buffer => {
      const samples = buffer.getChannelData(0)
      let energy = 0, hash = 0
      for (const sample of samples) {
        energy += sample * sample
        hash = Math.imul(hash, 31) + Math.round(sample * 32767)
      }
      return { duration: buffer.duration, rms: Math.sqrt(energy / samples.length), hash }
    }
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (...args) {
      const clip = { ...window.describeClip(this.buffer), ended: false }
      this.addEventListener('ended', () => { clip.ended = true })
      start.apply(this, args)
      window.played.push(clip)
    }
  }, brokenEngine)
  await staff.goto(url + '/staff')
  await staff.fill('#key', key)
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

async function verifyRecordings(page) {
  const { banks, clips, numeric } = await page.evaluate(async () => {
    const { offlineVoice } = await import('/src/components/offlineVoice.js')
    const audio = new AudioContext()
    async function render(number, counter = 'Counter 1') {
      const source = await offlineVoice(audio, number, counter, { volume: 80, rate: 95 })
      return window.describeClip(source.buffer)
    }
    try {
      const clips = []
      for (const prefix of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') clips.push(await render(prefix + '001'))
      for (const number of [43, 999, 1000, 'Z1234567890']) clips.push(await render(number))
      clips.push(await render(43, 'Counter 2'), await render(43, 'Billing'))
      const banks = performance.getEntriesByType('resource')
        .map(entry => new URL(entry.name).pathname)
        .filter(path => path.startsWith('/assets/heart/'))
      return { banks, clips, numeric: await render(1) }
    } finally {
      await audio.close()
    }
  })
  assert.deepEqual(new Set(banks), new Set(['letters', 'digits', 'counters', 'phrases'].map(name => '/assets/heart/' + name + '.wav')))
  assert.deepEqual(numeric, clips[0], 'Unprefixed ticket 1 should sound like A001')
  assert.ok(clips.every(clip => clip.duration > 2 && clip.rms > 0.001))
  assert.equal(new Set(clips.map(clip => clip.hash)).size, clips.length)
  return clips[1]
}

async function verifyQueuePrefix(expected) {
  const pilot = await fixture({ QUEUE_PILOT_CONFIG: JSON.stringify({
    staff: [],
    queues: [{
      id: 'main', company: 'demo-company', location: 'demo-location',
      label: 'Billing', locationLabel: 'Demo location', ticketPrefix: 'B',
      counters: [{ id: 'counter-1', label: 'Counter 1' }]
    }]
  }) })
  try {
    const url = await pilot.start()
    const staff = await openSettings(url, false, pilot.key)
    await staff.check('#voiceAuto')
    await staff.click('#saveVoice')
    const display = await browser.newPage()
    const visitor = await browser.newPage()
    for (const page of [display, visitor]) {
      page.setDefaultTimeout(10000)
      page.on('pageerror', error => errors.push(error.message))
    }
    await display.goto(url + '/display')
    await visitor.goto(url)
    await visitor.click('#join')
    await visitor.locator('#number').getByText('B001', { exact: true }).waitFor()
    await staff.click('#call')
    await staff.locator('#activeNumber').getByText('B001', { exact: true }).waitFor()
    await display.locator('#displayCalls').getByText('B001', { exact: true }).waitFor()
    assert.equal((await playback(staff, 1)).hash, expected.hash, 'The announcement should say B001')
    await Promise.all([staff.close(), visitor.close(), display.close()])
  } finally {
    await pilot.close()
  }
}

try {
  const url = await app.start()
  const staff = await openSettings(url, false)
  assert.equal(await staff.inputValue('#voiceName'), 'offline')
  const expectedB001 = await verifyRecordings(staff)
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
  assert.equal(await fallback.inputValue('#voiceName'), 'offline')
  await fallback.selectOption('#voiceName', 'broken')
  await fallback.click('#voiceTest')
  await playback(fallback, 1)
  assert.equal(await fallback.evaluate(() => window.attempts), 1)
  await fallback.locator('#voiceTest:enabled').waitFor()
  assert.doesNotMatch(await fallback.innerText('#voiceMessage'), /voice unavailable/i)
  await verifyQueuePrefix(expectedB001)
  assert.deepEqual(errors, [])
  console.log('Passed: Heart letters A–Z, numbered and named counters, B001 across screens and audio, replay and native voice fallback')
} finally {
  await browser.close()
  await app.close()
}
