import { $, show, run } from '../shared/ui.js'
import { renderQr, scanQr } from './qr.js'

export function createQrView(container, onError, onReady) {
  let current
  return function updateQr(value, description) {
    if (current === value) return
    current = value
    container.replaceChildren()
    if (!value) return
    const content = document.createElement('div')
    container.append(content)
    renderQr(content, value, { label: description }).then(() => {
      if (current === value) onReady?.()
    }, () => {
      if (current === value) onError()
    })
  }
}

export function mountArrivalScanner(verify) {
  const form = $('arrivalForm')
  const input = $('staffArrivalCode')
  const button = $('scanArrival')
  const video = $('arrivalVideo')
  let stopCamera

  function stop(message = '') {
    stopCamera?.()
    stopCamera = undefined
    show('scanArrival', 'Scan arrival QR')
    show('scanStatus', message)
    video.hidden = true
  }

  button.onclick = () => {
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
    show('scanArrival', 'Stop scanner')
    show('scanStatus', 'Hold the visitor’s arrival QR in view.')
    stopCamera = scanQr(video, value => {
      if (!/^[0-9]{8}$/.test(value)) {
        stop('This QR is not an arrival code. Scan the code from the called ticket or type it below.')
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

  form.onsubmit = event => {
    event.preventDefault()
    run($('verifyArrival'), async () => {
      const code = input.value
      await verify(code)
      input.value = ''
      stop()
    })
  }

  window.addEventListener('pagehide', () => stop())
  return {
    stop,
    reset() {
      input.value = ''
      stop()
    }
  }
}
