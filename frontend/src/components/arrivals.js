import { $, show, run } from '../shared/ui.js'
import { renderQr, scanQr } from './qr.js'

export function createQrView(container, onError) {
  let current
  return async function updateQr(value, description) {
    if (current === value) return
    current = value
    container.replaceChildren()
    if (!value) return
    const content = document.createElement('div')
    container.append(content)
    return renderQr(content, value, { label: description }).catch(() => {
      if (current === value) onError()
    })
  }
}

export function mountArrivalScanner(verify) {
  const dialog = $('staffArrival')
  const form = $('arrivalForm')
  const input = $('staffArrivalCode')
  const button = $('scanArrival')
  const video = $('arrivalVideo')
  const submit = $('verifyArrival')
  const manual = $('manualArrival')
  let stopCamera
  let blocked = ''
  let attempt = 0

  function feedback(message = '', invalid = false) {
    if (invalid) input.setAttribute('aria-invalid', 'true')
    else input.removeAttribute('aria-invalid')
    $('arrivalError').hidden = !message
    show('arrivalErrorText', message)
    if (invalid && !input.disabled) {
      input.focus()
      input.select()
    }
  }

  function controls() {
    const busy = submit.hasAttribute('aria-busy')
    input.disabled = Boolean(blocked)
    submit.disabled = button.disabled = busy || input.disabled
    manual.disabled = busy || blocked === 'offline'
  }

  function setAvailability(ready, visit) {
    const state = !ready ? 'offline' : visit?.canMarkMissed ? 'expired' : ''
    if (blocked === state) return
    blocked = state
    controls()
    stop()
    if (state === 'expired') {
      feedback(visit.recalledAt == null
        ? 'This arrival code has expired. Recall the ticket to generate a new code.'
        : 'This arrival code has expired. Check the ticket before marking arrival manually.', true)
    } else if (state === 'offline') {
      feedback('Unable to verify the code. Check your connection and try again.')
    } else {
      feedback()
    }
  }

  function stop(message = '') {
    stopCamera?.()
    stopCamera = undefined
    show('scanLabel', 'Scan arrival QR')
    show('scanStatus', message)
    video.hidden = true
  }

  button.onclick = () => {
    feedback()
    if (stopCamera) {
      stop()
      return
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      show('scanStatus', 'Camera scanning is unavailable. Enter the code from the ticket.')
      input.focus()
      return
    }

    video.hidden = false
    show('scanLabel', 'Stop scanner')
    show('scanStatus', 'Hold the visitor’s arrival QR in view.')
    stopCamera = scanQr(video, value => {
      if (!/^[0-9]{8}$/.test(value)) {
        stop()
        feedback('Scan the arrival QR on the called ticket or enter its 8-digit code.')
        input.focus()
        return
      }
      input.value = value
      stop('Code scanned. Select Verify code to record arrival.')
      $('verifyArrival').focus()
    }, () => {
      stop('Camera access is unavailable. Enter the code from the ticket.')
      input.focus()
    })
  }

  input.oninput = () => {
    attempt++
    feedback()
    if (!stopCamera) show('scanStatus', '')
  }
  form.onsubmit = async event => {
    event.preventDefault()
    if (submit.disabled) return
    stop()
    if (!input.validity.valid) {
      feedback('Enter an 8-digit arrival code.', true)
      return
    }
    const request = ++attempt
    feedback()
    await run(submit, async () => {
      controls()
      try {
        await verify(input.value)
      } catch (error) {
        if (!dialog.open || request !== attempt || blocked) return
        const network = ['network', 'offline', 'timeout'].includes(error.code)
        if (error.code === 'ARRIVAL_EXPIRED') {
          blocked = 'expired'
          controls()
        }
        feedback(network ? 'Unable to verify the code. Check your connection and try again.' : error.message,
          error.code?.startsWith('ARRIVAL_'))
      }
    })
    controls()
  }

  const onPageHide = () => stop()
  window.addEventListener('pagehide', onPageHide)
  function reset() {
    attempt++
    blocked = ''
    controls()
    feedback()
    input.value = ''
    stop()
  }
  dialog.onclose = () => {
    if (!dialog.open) reset()
  }
  return {
    stop,
    setAvailability,
    reset,
    destroy() {
      reset()
      window.removeEventListener('pagehide', onPageHide)
      dialog.onclose = null
      input.oninput = null
      button.onclick = null
      form.onsubmit = null
    }
  }
}
