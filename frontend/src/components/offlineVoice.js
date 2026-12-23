import { label } from '../shared/tickets.js'

// Sample boundaries of independently recorded Heart clips at 24 kHz.
const offsets = {
  letters: [0, 12881, 27219, 42503, 56784, 70450, 85114, 100218, 115928, 128172, 143945, 158523, 172241, 186693, 200786, 213310, 227669, 242762, 256978, 271888, 287019, 301096, 315002, 333282, 348966, 363878, 377963],
  digits: [0, 18222, 32685, 46853, 62523, 77686, 94463, 111689, 128235, 143313, 158506],
  counters: [0, 40588, 81482, 122918, 163357, 205236, 248294, 291873, 332912, 374975, 414974, 459236, 502864, 548589, 594324, 641238, 689941, 738666, 782618, 827733, 871203],
  phrases: [0, 22488, 59576, 109810, 149525],
}
const banks = new Map()
async function load(audio, name) {
  const response = await fetch('/assets/heart/' + name + '.wav')
  if (!response.ok) throw Error('Announcement audio unavailable')
  const buffer = await audio.decodeAudioData(await response.arrayBuffer())
  const samples = buffer.getChannelData(0)
  const boundaries = offsets[name].map(n => Math.round(n * buffer.sampleRate / 24000))
  return boundaries.slice(1).map((end, i) => samples.subarray(boundaries[i], end))
}

async function clip(audio, name, index) {
  const key = name + audio.sampleRate
  if (!banks.has(key)) {
    banks.set(key, load(audio, name).catch(error => {
      banks.delete(key)
      throw error
    }))
  }
  return (await banks.get(key))[index]
}

function parts(audio, number, destination) {
  const phrase = i => clip(audio, 'phrases', i)
  if (number == null) return [phrase(3)]
  const ticket = label(number)
  const digits = text => Array.from(text, digit => clip(audio, 'digits', Number(digit)))
  const letter = ticket.charCodeAt(0) - 65
  const counter = /^counter\s+(\d+)$/i.exec(destination)?.[1]
  const pieces = [phrase(0), clip(audio, 'letters', letter), ...digits(ticket.slice(1)),
    new Float32Array(Math.round(audio.sampleRate * .15))]
  if (!counter) return [...pieces, phrase(2)]
  if (/^[1-9]\d*$/.test(counter) && Number(counter) < offsets.counters.length) {
    return [...pieces, clip(audio, 'counters', Number(counter) - 1)]
  }
  return [...pieces, phrase(1), ...digits(counter)]
}

export async function offlineVoice(audio, number, destination, prefs) {
  const pieces = await Promise.all(parts(audio, number, destination))
  const length = pieces.reduce((n, piece) => n + piece.length, 0)
  const buffer = audio.createBuffer(1, length, audio.sampleRate)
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
