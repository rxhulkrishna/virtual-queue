import { label } from '../shared/tickets.js'

// Sample boundaries in the 16 kHz mono recording, before browser resampling.
const offsets = [
  0, 8866, 17893, 25960, 36223, 44915, 54135, 62001, 71936, 78200, 87216,
  109797, 141059, 173972, 202327, 241402, 269060
]
const ticketPrefix = 10
const counterOne = 11
const counterTwo = 12
const counterPrefix = 13
const checkDisplay = 14
const testMessage = 15

function clips(number, destination) {
  if (number == null) return [testMessage]
  const parts = [ticketPrefix, ...Array.from(label(number).slice(1), Number)]
  const counter = /^counter\s+(\d+)$/i.exec(destination)?.[1]
  if (counter === '1') return [...parts, counterOne]
  if (counter === '2') return [...parts, counterTwo]
  if (counter) return [...parts, counterPrefix, ...Array.from(counter, Number)]
  return [...parts, checkDisplay]
}

let recording
async function load(audio) {
  const response = await fetch('/assets/voice-en.wav')
  if (!response.ok) throw Error('Announcement audio unavailable')
  return audio.decodeAudioData(await response.arrayBuffer())
}

export async function offlineVoice(audio, number, destination, prefs) {
  recording ??= load(audio).catch(error => {
    recording = undefined
    throw error
  })
  const bank = await recording
  const samples = bank.getChannelData(0)
  const index = offsets.map(offset => Math.round(offset * bank.sampleRate / 16000))
  const pieces = clips(number, destination).map(i => samples.subarray(index[i], index[i + 1]))
  const length = pieces.reduce((n, piece) => n + piece.length, 0)
  const buffer = audio.createBuffer(1, length, bank.sampleRate)
  let start = 0
  for (const piece of pieces) {
    buffer.copyToChannel(piece, 0, start)
    start += piece.length
  }
  const source = audio.createBufferSource()
  const gain = audio.createGain()
  source.buffer = buffer
  source.playbackRate.value = prefs.rate / 100
  gain.gain.value = prefs.volume / 100
  source.connect(gain).connect(audio.destination)
  return source
}
