import { offlineVoice } from './offlineVoice.js'
import { $, show } from '../shared/ui.js'
import { openDialog } from '../shared/dialogs.js'
import { label } from '../shared/tickets.js'

const digits = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine']
const delay = ms => new Promise(resolve => setTimeout(resolve, ms))

export function mountAnnouncements({ display = false, report }) {
  const synth = window.speechSynthesis
  const native = Boolean(synth && window.SpeechSynthesisUtterance)
  const supported = native || Boolean(window.AudioContext)
  const voices = () => native ? synth.getVoices() : []
  const dialog = $('voiceDialog')
  const opener = $(display ? 'displayVoice' : 'voiceSettings')
  let queue, settings, audio, current, generation = 0
  let sequence = Promise.resolve()
  let seen = null
  const storageKey = () => 'voice:' + (display ? 'display:' : 'staff:') + queue

  function summary() {
    if (display) {
      show('displayVoiceLabel', settings.auto ? 'Voice on' : 'Voice off')
      opener.setAttribute('aria-pressed', settings.auto)
    } else {
      const target = settings.output === 'display' ? 'Public display' : 'This device'
      show('voiceSummary', target + (settings.auto ? ' · Automatic' : ' · Manual only'))
    }
  }

  function selectQueue(id) {
    if (id === queue && settings) return
    stop()
    queue = id
    seen = null
    let saved
    try { saved = JSON.parse(localStorage.getItem(storageKey())) } catch {}
    settings = { output: 'staff', auto: supported, chime: true, volume: 80, rate: 100, ...saved }
    settings.voice = saved?.voice || (window.AudioContext ? 'offline' : '')
    // A display needs a user gesture to start audio on each page load.
    if (display) settings.auto = false
    summary()
  }

  function unlock() {
    if (!window.AudioContext) return
    try {
      audio ??= new AudioContext()
      if (audio.state === 'suspended') audio.resume().catch(() => {})
    } catch {}
  }

  async function chime(volume) {
    if (audio?.state !== 'running') return
    const start = audio.currentTime
    for (const [offset, pitch] of [[0, 660], [.16, 880]]) {
      const tone = audio.createOscillator()
      const level = audio.createGain()
      tone.frequency.value = pitch
      const at = start + offset
      level.gain.setValueAtTime(0, at)
      level.gain.linearRampToValueAtTime(volume * .13, at + .02)
      level.gain.exponentialRampToValueAtTime(.0001, at + .32)
      tone.connect(level).connect(audio.destination)
      tone.start(at)
      tone.stop(at + .33)
    }
    await delay(500)
  }

  function stop() {
    generation++
    current?.()
  }

  async function browserVoice(text, prefs, available) {
    const utterance = new SpeechSynthesisUtterance(text)
    const voice = available.find(item => item.voiceURI === prefs.voice)
    if (voice) utterance.voice = voice
    utterance.lang = voice?.lang || 'en-US'
    utterance.volume = prefs.volume / 100
    utterance.rate = prefs.rate / 100
    return new Promise(resolve => {
      function finish(success) {
        if (current !== cancel) return
        clearTimeout(timeout)
        current = null
        resolve(success)
      }
      function cancel() {
        finish(false)
        synth.cancel()
      }
      current = cancel
      let timeout = setTimeout(cancel, 2500)
      utterance.onstart = () => {
        clearTimeout(timeout)
        timeout = setTimeout(cancel, 15000)
      }
      utterance.onend = () => finish(true)
      utterance.onerror = () => finish(false)
      try { synth.speak(utterance) } catch { finish(false) }
    })
  }

  function speak(number, destination, prefs = settings, valid = () => true, test = false) {
    const version = generation
    const expires = Date.now() + 20000
    const error = () => {
      if (version !== generation) return
      const message = audio?.state === 'suspended'
        ? 'Audio is paused. Allow sound for this site and try again.'
        : 'Couldn’t play the announcement. Check your audio output and try again.'
      if (dialog.open) show('voiceMessage', message)
      else report(message)
    }
    const ready = () => version === generation && valid() && Date.now() <= expires
    async function play() {
      if (!ready()) return
      if (prefs.chime) await chime(prefs.volume / 100)
      if (!ready()) return
      const available = voices()
      if (native && (prefs.voice !== 'offline' || !audio) && (available.length || !audio)) {
        const spoken = [...label(number)].map(c => digits[c] ?? c).join(' ')
        const text = test ? 'This is a test announcement.' :
          'Ticket number ' + spoken + ', please proceed to ' + destination + '.'
        if (await browserVoice(text, prefs, available).catch(() => false)) return
      }
      if (!ready()) return
      if (!audio) return error()
      const source = await offlineVoice(audio, number, destination, prefs)
      if (!ready()) return
      if (audio.state !== 'running') return error()
      await new Promise(resolve => {
        const finish = () => {
          if (current === cancel) current = null
          resolve()
        }
        const cancel = () => {
          source.stop()
          finish()
        }
        source.onended = finish
        source.start()
        current = cancel
      })
    }
    sequence = sequence.then(() => navigator.locks
      ? navigator.locks.request('queue-speaker', play) : play()).catch(error)
    return sequence
  }

  function listVoices() {
    const selected = $('voiceName').value || settings.voice
    const available = voices()
    const options = available.map(v => new Option(v.name + ' (' + v.lang + ')', v.voiceURI))
    if (window.AudioContext) options.unshift(new Option('Heart · English (offline)', 'offline'))
    if (available.length || !options.length) options.push(new Option('Browser default', 'browser'))
    $('voiceName').replaceChildren(...options)
    if (options.some(option => option.value === selected)) $('voiceName').value = selected
  }

  function readForm() {
    return {
      auto: $('voiceAuto').checked, output: $('voiceOutput').value,
      volume: $('voiceVolume').valueAsNumber, rate: $('voiceRate').valueAsNumber,
      voice: $('voiceName').value, chime: $('voiceChime').checked
    }
  }

  function preview() {
    const prefs = readForm()
    const remote = !display && prefs.output === 'display'
    $('voiceLocal').hidden = remote || !supported
    $('voiceAuto').disabled = !remote && !supported
    $('saveVoice').disabled = !remote && !supported
    show('volumeValue', prefs.volume + '%')
    show('rateValue', prefs.rate / 100 + '×')
    show('voiceHint', remote ? 'Enable voice on one public display for this queue. Use that screen to adjust the sound.'
      : !supported ? 'This browser doesn’t support voice announcements.'
        : display ? 'Play calls sent here by staff. Enable this on one screen per queue after opening the display.'
          : 'Applies to this queue in this browser. The speaker button repeats a call without restarting the timer.')
  }

  opener.onclick = () => {
    $('voiceOutputField').hidden = display
    show('voiceAutoLabel', display ? 'Play announcements here' : 'Announce calls and recalls')
    $('voiceAuto').checked = settings.auto
    $('voiceOutput').value = settings.output
    $('voiceVolume').value = settings.volume
    $('voiceRate').value = settings.rate
    $('voiceChime').checked = settings.chime
    $('voiceName').value = ''
    listVoices()
    show('voiceMessage', '')
    preview()
    openDialog(dialog)
  }
  synth?.addEventListener('voiceschanged', listVoices)
  $('voiceForm').oninput = preview
  $('voiceTest').onclick = async () => {
    unlock()
    show('voiceMessage', '')
    $('voiceTest').disabled = true
    await speak(null, null, readForm(), undefined, true)
    $('voiceTest').disabled = false
  }
  $('voiceForm').onsubmit = event => {
    event.preventDefault()
    stop()
    settings = readForm()
    if (settings.auto && settings.output === 'staff') unlock()
    try { localStorage.setItem(storageKey(), JSON.stringify(settings)) } catch {}
    summary()
    dialog.close()
  }

  function updateDisplay(data) {
    const events = data.announcements || []
    const previous = seen
    seen = new Set(events.map(event => event.eventId))
    if (!previous || !settings.auto) return
    for (const event of events) {
      if (previous.has(event.eventId) || data.serverTime - event.at > 15) continue
      const claim = () => {
        const key = 'played:' + queue
        try {
          const recent = JSON.parse(localStorage.getItem(key) || '[]')
          if (recent.includes(event.eventId)) return
          localStorage.setItem(key, JSON.stringify([...recent.slice(-63), event.eventId]))
        } catch {}
        speak(label(event.number, data.ticketPrefix), event.label, settings, () => settings.auto && seen.has(event.eventId))
      }
      if (navigator.locks) void navigator.locks.request('display-voice:' + queue, claim)
      else claim()
    }
  }

  return {
    selectQueue, updateDisplay, speak, unlock,
    get target() { return settings.output },
    get automatic() { return settings.auto ? settings.output : null },
    destroy() {
      stop()
      dialog.close()
      synth?.removeEventListener('voiceschanged', listVoices)
      audio?.close().catch(() => {})
      opener.onclick = $('voiceForm').oninput = $('voiceForm').onsubmit = $('voiceTest').onclick = null
    }
  }
}
