import { POLL_INTERVAL_MS } from '../config/client.js'

export const $ = id => document.getElementById(id)
export const show = (id, value) => {
  if ($(id).textContent !== String(value)) $(id).textContent = value
}

export function setTicketState(panel, state) {
  if (panel.dataset.state === state) return
  const previous = panel.dataset.state
  panel.dataset.state = state
  if (!previous || matchMedia('(prefers-reduced-motion: reduce)').matches) return

  const number = panel.querySelector('.ticket-number')
  number.getAnimations().forEach(animation => animation.cancel())
  number.animate([
    { opacity: 0.72, transform: 'translateY(3px)' },
    { opacity: 1, transform: 'translateY(0)' }
  ], { duration: 180, easing: 'ease-out' })
}

let busy = false
let version = 0
export async function run(button, task) {
  if (busy) return
  busy = true
  version++
  button.disabled = true
  show('error', '')
  try { await task() }
  catch (err) { show('error', err.status === 409 ? err.message : err.message + ' Please retry.') }
  finally {
    busy = false
    button.disabled = false
  }
}

export function poll(load, render, onError) {
  let polling = false
  let stopped = false
  function stop() {
    stopped = true
    clearInterval(timer)
  }
  async function refresh() {
    if (busy || polling || stopped) return
    polling = true
    const start = version
    try {
      const data = await load()
      // Ignore reads started before the most recent user action.
      if (stopped || start !== version) return
      render(data)
      show('connection', '')
    } catch (err) {
      if (stopped || start !== version) return
      if (!onError?.(err, stop)) show('connection', err.message + ' Retrying…')
    } finally { polling = false }
  }
  const timer = setInterval(refresh, POLL_INTERVAL_MS)
  refresh()
  return stop
}
