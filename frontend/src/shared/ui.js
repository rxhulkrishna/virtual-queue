import { POLL_INTERVAL_MS } from '../config/client.js'

export const $ = id => document.getElementById(id)
export const show = (id, value) => {
  if ($(id).textContent !== String(value)) $(id).textContent = value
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
  catch (err) { show('error', err.message + ' Please retry.') }
  finally {
    busy = false
    button.disabled = false
  }
}

export function poll(load, render, onError) {
  let polling = false
  async function refresh() {
    if (busy || polling) return
    polling = true
    const start = version
    try {
      const data = await load()
      // Ignore reads started before the most recent user action.
      if (start !== version) return
      render(data)
      show('connection', '')
    } catch (err) {
      if (start !== version) return
      show('connection', err.message + ' Retrying…')
      onError?.()
    } finally { polling = false }
  }
  refresh()
  setInterval(refresh, POLL_INTERVAL_MS)
}
