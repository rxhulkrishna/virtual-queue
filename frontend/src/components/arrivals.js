import { $, show, run } from '../shared/ui.js'
import { renderQr, scanQr } from './qr.js'

export function createQrView(container, onError) {
  let current
  return function updateQr(value, description) {
    if (current === value) return
    current = value
    container.replaceChildren()
    if (!value) return
    const content = document.createElement('div')
    container.append(content)
    renderQr(content, value, { label: description }).catch(() => {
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
  let stopCamera

  function stop(message = '') {
    stopCamera?.()
    stopCamera = undefined
    show('scanLabel', 'Scan arrival QR')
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
    show('scanLabel', 'Stop scanner')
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
      stop()
      try {
        await verify(code)
        input.value = ''
      } catch (error) {
        if (!dialog.open) throw error
        show('scanStatus', error.message)
        input.select()
      }
    })
  }

  const onPageHide = () => stop()
  window.addEventListener('pagehide', onPageHide)
  function reset() {
    input.value = ''
    stop()
  }
  dialog.onclose = () => {
    if (!dialog.open) reset()
  }
  return {
    stop,
    reset,
    destroy() {
      reset()
      window.removeEventListener('pagehide', onPageHide)
      dialog.onclose = null
      button.onclick = null
      form.onsubmit = null
    }
  }
}
