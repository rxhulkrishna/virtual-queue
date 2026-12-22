import { watch } from '../api/live.js'
import { connectionError } from '../api/api.js'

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
  button.setAttribute('aria-busy', 'true')
  show('error', '')
  try { await task() }
  catch (err) { show('error', err.message) }
  finally {
    busy = false
    button.removeAttribute('aria-busy')
    button.disabled = false
  }
}

export function liveView(body, load, render, onError, terminal = () => false, background) {
  function report(error) {
    if (!onError?.(error)) show('connection', error.message + (error.retryable ? ' Retrying…' : ''))
  }

  function display(data) {
    render(data)
    show('connection', '')
    if (terminal(data)) live.stop()
  }

  const live = watch({
    body, background,
    busy: () => busy,
    offline: () => report(connectionError()),
    async refresh() {
      const start = version
      try {
        const data = await load()
        // Ignore reads started before the most recent user action.
        if (start !== version || !navigator.onLine) return false
        display(data)
        return data
      } catch (error) {
        if (start !== version) return false
        report(error)
        throw error
      }
    }
  })
  return data => {
    display(data)
    live.accept(data)
  }
}
