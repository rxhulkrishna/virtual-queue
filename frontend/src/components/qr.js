const renderings = new WeakMap()
const QUIET_ZONE = 4
const PIXELS_PER_MODULE = 6
const SCAN_INTERVAL_MS = 150
const MAX_FRAME_WIDTH = 640
let decoder

export async function renderQr(container, value, { label = 'QR code' } = {}) {
  const previous = renderings.get(container)
  if (previous?.value === value && container.firstElementChild === previous.canvas) return
  const rendering = { value }
  renderings.set(container, rendering)
  container.replaceChildren()

  const response = await fetch('/api/qr', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(8000),
    body: JSON.stringify({ value })
  })
  if (!response.ok) throw Error('Unable to generate a QR code.')
  const { size, modules } = await response.json()
  if (renderings.get(container) !== rendering) return

  const canvas = document.createElement('canvas')
  canvas.className = 'qr-image'
  canvas.width = canvas.height = (size + 2 * QUIET_ZONE) * PIXELS_PER_MODULE
  canvas.setAttribute('role', 'img')
  canvas.setAttribute('aria-label', label)
  const context = canvas.getContext('2d')
  context.fillStyle = '#fff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.fillStyle = '#000'
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (modules[y * size + x] === '1') {
        context.fillRect((x + QUIET_ZONE) * PIXELS_PER_MODULE, (y + QUIET_ZONE) * PIXELS_PER_MODULE,
          PIXELS_PER_MODULE, PIXELS_PER_MODULE)
      }
    }
  }
  rendering.canvas = canvas
  container.replaceChildren(canvas)
}

export function scanQr(video, onValue, onError) {
  let stream, timer, stopped = false
  const frame = document.createElement('canvas')
  const context = frame.getContext('2d', { willReadFrequently: true })

  function stop() {
    stopped = true
    clearTimeout(timer)
    stream?.getTracks().forEach(track => track.stop())
    if (video.srcObject === stream) video.srcObject = null
  }

  function failure() {
    stop()
    onError(new Error('Camera unavailable. Enter the arrival code instead.'))
  }

  function readFrame(decode) {
    if (stopped) return
    try {
      if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && video.videoWidth) {
        const width = Math.min(video.videoWidth, MAX_FRAME_WIDTH)
        const height = Math.max(1, Math.round(width * video.videoHeight / video.videoWidth))
        if (frame.width !== width || frame.height !== height) {
          frame.width = width
          frame.height = height
        }
        context.drawImage(video, 0, 0, width, height)
        const pixels = context.getImageData(0, 0, width, height)
        const result = decode(pixels.data, width, height, { inversionAttempts: 'dontInvert' })
        if (result?.data) {
          stop()
          onValue(result.data)
          return
        }
      }
      timer = setTimeout(() => readFrame(decode), SCAN_INTERVAL_MS)
    } catch {
      failure()
    }
  }

  async function start() {
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw Error()
      decoder ||= import('/vendor/jsqr.js').then(() => globalThis.jsQR).catch(error => {
        decoder = undefined
        throw error
      })
      const decode = await decoder
      if (stopped) return
      stream = await navigator.mediaDevices.getUserMedia({
        audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: MAX_FRAME_WIDTH } }
      })
      if (stopped) {
        stop()
        return
      }
      video.srcObject = stream
      await video.play()
      readFrame(decode)
    } catch {
      if (!stopped) failure()
    }
  }

  start()
  return stop
}
