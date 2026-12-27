import { request, retryAfterMs } from './api.js'
import { API_BASE, REQUEST_TIMEOUT_MS, STREAM_TIMEOUT_MS, POLL_INTERVAL_MS, IDLE_POLL_INTERVAL_MS } from '../config/client.js'

const labels = {
  live: 'Connected', connecting: 'Connecting…', reconnecting: 'Reconnecting…',
  polling: 'Periodic updates', offline: 'Offline'
}

// Fetch allows a bearer header and a private ticket key in the body. The
// stream carries invalidations only. Snapshots always come from the read API.
async function stream(body, staffKey, controller, receive) {
  let timeout
  function arm(ms) {
    clearTimeout(timeout)
    timeout = setTimeout(() => controller.abort(), ms)
  }
  arm(REQUEST_TIMEOUT_MS)
  try {
    const response = await fetch(API_BASE + 'events', request(body, staffKey, controller.signal))
    if ([401, 403, 410].includes(response.status)) return receive('expired')
    if (response.status === 429 || response.status === 503) return retryAfterMs(response)
    if (!response.ok || !response.headers.get('content-type')?.startsWith('text/event-stream')) return
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
    let ready = false
    let buffer = ''
    while (true) {
      const { value, done } = await reader.read()
      if (done) return
      buffer += value
      const frames = buffer.split(/\r?\n\r?\n/)
      buffer = frames.pop()
      if (buffer.length > 4096) return
      for (const frame of frames) {
        const type = /^event: *(\w+)/m.exec(frame)?.[1]
        if (type === 'expired') return receive(type)
        if (ready && frame.startsWith(':')) arm(STREAM_TIMEOUT_MS)
        if (type === 'ready' || type === 'change') {
          const { version } = JSON.parse(/^data: *(.*)$/m.exec(frame)[1])
          if (typeof version !== 'string' || !version || (!ready && type !== 'ready')) return
          ready = true
          arm(STREAM_TIMEOUT_MS)
          receive(type, version)
        }
      }
    }
  } finally {
    clearTimeout(timeout)
    controller.abort()
  }
}

export function watch({ body, staffKey, refresh, initial, busy, offline, background }) {
  const badge = document.getElementById('liveStatus')
  const listeners = new AbortController()
  let snapshot = initial
  let transport, reconnectTimer, readTimer, pollTimer
  let failures = 0
  let readFailures = 0
  let reading = false
  let connected = false
  let stopped = false
  let suspended = false
  let pendingVersion
  let forced = false
  let readNotBefore = 0
  let streamNotBefore = 0
  const paused = () => stopped || suspended || (document.hidden && !background?.enabled) || !navigator.onLine
  const backoff = attempts => Math.min(1000 * 2 ** (attempts - 1), 30000)

  function status(state) {
    badge.hidden = !state
    if (state && badge.dataset.state !== state) {
      badge.dataset.state = state
      badge.textContent = labels[state]
      badge.title = labels[state]
    }
  }

  function scheduleRead(delay = 0) {
    clearTimeout(readTimer)
    if (!paused() && !reading) readTimer = setTimeout(read, Math.max(delay, readNotBefore - performance.now()))
  }

  function retry(error) {
    if (stopped) return
    if (error?.retryAfterMs) readNotBefore = Math.max(readNotBefore, performance.now() + error.retryAfterMs)
    forced = true
    readFailures++
    status(navigator.onLine ? 'reconnecting' : 'offline')
    scheduleRead(backoff(readFailures))
  }

  function accept(data) {
    if (stopped) return
    snapshot = data
    readFailures = 0
    readNotBefore = 0
    forced = false
    if (pendingVersion === data.queueVersion) pendingVersion = undefined
    if (!pendingVersion) clearTimeout(readTimer)
    if (paused()) return
    if (connected) status('live')
    else if (failures) {
      status('polling')
      fallback()
    }
    else if (!transport && !reconnectTimer) {
      status('connecting')
      connect()
    }
  }

  async function read() {
    if (paused() || reading) return
    if (busy?.()) return scheduleRead(200)
    reading = true
    forced = false
    pendingVersion = undefined
    try {
      const data = await refresh()
      if (stopped) return
      if (data) accept(data)
      else forced = true
    } catch (error) {
      if (error.retryable === false) stop()
      else retry(error)
    } finally {
      reading = false
      if (!stopped && (forced || pendingVersion)) scheduleRead(readFailures ? backoff(readFailures) : 200)
    }
  }

  function fallback() {
    clearTimeout(pollTimer)
    if (paused() || connected) return
    const active = snapshot?.active || snapshot?.calls?.length || ['called', 'arrived'].includes(snapshot?.status)
    const idle = snapshot?.intake?.state === 'ended' ||
      (!active && (snapshot?.paused || snapshot?.availability?.blocked))
    pollTimer = setTimeout(() => {
      if (!readFailures) scheduleRead()
      fallback()
    }, idle ? IDLE_POLL_INTERVAL_MS : POLL_INTERVAL_MS)
  }

  async function connect() {
    reconnectTimer = undefined
    if (paused() || transport) return
    if (streamNotBefore > performance.now()) {
      reconnectTimer = setTimeout(connect, streamNotBefore - performance.now())
      return
    }
    const controller = transport = new AbortController()
    try {
      const delay = await stream(body, staffKey, controller, (type, version) => {
        if (transport !== controller) return
        if (type === 'expired') {
          forced = true
          return scheduleRead()
        }
        connected = true
        failures = 0
        clearTimeout(pollTimer)
        if (!readFailures) status('live')
        // A ready event closes the gap between the initial read and subscribing,
        // including changes missed during a reconnect or while the tab was hidden.
        if (version !== snapshot?.queueVersion) {
          pendingVersion = version
          if (!readFailures) scheduleRead()
        }
      })
      if (delay) streamNotBefore = performance.now() + delay
    } catch {
      // A closed socket, malformed stream or buffering proxy all use the same fallback.
    } finally {
      if (transport === controller) {
        transport = undefined
        connected = false
        if (!paused()) {
          status('polling')
          if (!failures) fallback()
          reconnectTimer = setTimeout(connect, Math.max(backoff(++failures), streamNotBefore - performance.now()))
        }
      }
    }
  }

  function suspend() {
    clearTimeout(readTimer)
    clearTimeout(pollTimer)
    clearTimeout(reconnectTimer)
    reconnectTimer = undefined
    failures = 0
    connected = false
    transport?.abort()
    transport = undefined
    if (!navigator.onLine && !stopped) {
      status('offline')
      offline?.()
      forced = true
    }
  }

  function resume() {
    if (paused()) return suspend()
    if (connected || transport) return
    status('connecting')
    if (snapshot) connect()
    if (!snapshot || forced || readFailures || pendingVersion) scheduleRead()
  }

  function stop() {
    stopped = true
    listeners.abort()
    suspend()
    status(null)
  }

  const options = { signal: listeners.signal }
  window.addEventListener('offline', suspend, options)
  window.addEventListener('online', resume, options)
  window.addEventListener('pagehide', () => {
    suspended = true
    suspend()
  }, options)
  window.addEventListener('pageshow', event => {
    if (!event.persisted) return
    suspended = false
    resume()
  }, options)
  document.addEventListener('visibilitychange', resume, options)
  background?.addEventListener('change', resume, options)
  background?.addEventListener('refresh', () => scheduleRead(), options)
  resume()
  return { stop, accept, retry }
}
