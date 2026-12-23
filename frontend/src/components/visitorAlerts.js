import { icon } from './icons.js'
import { openDialog } from '../shared/dialogs.js'
import { $, show } from '../shared/ui.js'
import { formatTime, label } from '../shared/tickets.js'

function controls() {
  $('ticketPanel').insertAdjacentHTML('afterend', `
    <button class="btn" id="ticketAlerts" aria-haspopup="dialog" hidden>
      Ticket alerts <span id="ticketAlertState">Off</span>
    </button>
    <p id="ticketAlertFeedback" role="status"></p>`)
  document.body.insertAdjacentHTML('beforeend', `
    <dialog id="ticketAlertDialog" aria-labelledby="ticketAlertTitle">
      <div class="row between titlebar">
        <h2 id="ticketAlertTitle">Ticket alerts</h2>
        <button class="icon flat" aria-label="Close"></button>
      </div>
      <p>Keep this tab open for alerts when you reach the front of the queue, get called or change counters.</p>
      <label class="row between">
        <span>Browser notifications<small id="notificationHint" role="status"></small></span>
        <input type="checkbox" id="visitorNotify">
      </label>
      <label class="row between">
        <span>Sound<small>Play a short chime.</small></span>
        <input type="checkbox" id="visitorSound">
      </label>
      <label class="row between">
        Vibrate
        <input type="checkbox" id="visitorVibrate">
      </label>
      <label class="row between">
        <span>Return reminder<small>Alert me 30 seconds before my deadline.</small></span>
        <input type="checkbox" id="visitorReminder">
      </label>
      <button class="btn primary">Done</button>
    </dialog>`)
  const button = $('ticketAlerts')
  const dialog = $('ticketAlertDialog')
  button.prepend(icon('bell'))
  button.append(icon('right'))
  dialog.querySelector('.icon').append(icon('close'))
  dialog.querySelectorAll('button').forEach(close => { close.onclick = () => dialog.close() })
  dialog.onclick = event => {
    if (event.target !== dialog) return
    const rect = dialog.getBoundingClientRect()
    if (event.clientX < rect.left || event.clientX > rect.right ||
        event.clientY < rect.top || event.clientY > rect.bottom) dialog.close()
  }
  return { button, dialog }
}

function message(before, now, ticket) {
  const destination = ticket.counterLabel || 'the main counter'
  if (now.next && !before.next) return 'You’re next. Please stay nearby.'
  if (now.called && !ticket.returnElapsed) {
    const instruction = 'Go to ' + destination + ' by ' + formatTime(ticket.returnBy) + '.'
    if (now.recall && now.recall !== before.recall) return 'Staff called you again. ' + instruction
    if (!before.called) return 'It’s your turn. ' + instruction
    if (now.counter !== before.counter) return 'Your counter changed. ' + instruction
    if (now.remind && !before.remind) return 'Your return window ends soon. ' + instruction
  }
  if (ticket.status === 'arrived' && before.counter && now.counter !== before.counter) {
    return 'Your counter changed. Please go to ' + destination + '.'
  }
}

export function visitorAlerts() {
  const { button, dialog } = controls()
  const background = new EventTarget()
  const notify = $('visitorNotify')
  const sound = $('visitorSound')
  const vibrate = $('visitorVibrate')
  const reminder = $('visitorReminder')
  let ticket, checkedAt, storage, timer, audio, notification
  let unsupported = false
  sound.closest('label').hidden = !window.AudioContext
  vibrate.closest('label').hidden = !navigator.vibrate

  function read() {
    try { return JSON.parse(localStorage.getItem(storage)) || {} }
    catch { return {} }
  }

  function permission() {
    unsupported ||= !window.Notification || !Notification.requestPermission
    const denied = !unsupported && Notification.permission === 'denied'
    notify.disabled = unsupported || denied
    if (notify.disabled || Notification.permission !== 'granted') notify.checked = false
    show('notificationHint', unsupported ? 'This browser can’t show notifications for this page.'
      : denied ? 'Blocked. Allow notifications in your browser’s site settings.'
        : 'Show your ticket number and counter on this device.')
  }

  function sync() {
    const prefs = read()
    notify.checked = !!prefs.notify
    sound.checked = !!prefs.sound && !!window.AudioContext
    vibrate.checked = !!prefs.vibrate && !!navigator.vibrate
    reminder.checked = prefs.reminder !== false
    permission()
    const enabled = notify.checked || sound.checked || vibrate.checked
    reminder.disabled = !enabled
    show('ticketAlertState', enabled ? 'On' : 'Off')
    $('ticketAlertState').classList.toggle('enabled', enabled)
    if (background.enabled !== enabled) {
      background.enabled = enabled
      background.dispatchEvent(new Event('change'))
    }
    if (!enabled) {
      clearTimeout(timer)
      notification?.close()
      show('ticketAlertFeedback', '')
    }
  }

  async function chime() {
    try {
      audio ??= new AudioContext()
      if (audio.state !== 'running') {
        if (!navigator.userActivation?.hasBeenActive) throw Error()
        await audio.resume()
      }
      if (!sound.checked || !ticket) return
      for (const [offset, tone] of [[0, 660], [0.17, 880]]) {
        const start = audio.currentTime + offset
        const oscillator = audio.createOscillator()
        const gain = audio.createGain()
        oscillator.frequency.value = tone
        gain.gain.setValueAtTime(0, start)
        gain.gain.linearRampToValueAtTime(0.15, start + 0.015)
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.35)
        oscillator.connect(gain).connect(audio.destination)
        oscillator.start(start)
        oscillator.stop(start + 0.36)
      }
    } catch {
      show('ticketAlertFeedback', 'Open Ticket alerts and turn sound back on to hear the chime.')
    }
  }

  function deliver(body) {
    if (sound.checked) chime()
    if (vibrate.checked) navigator.vibrate?.([180, 80, 180])
    if (!notify.checked) return
    try {
      notification?.close()
      notification = new Notification('Ticket ' + label(ticket.number ?? ticket.id, ticket.ticketPrefix), {
        body, tag: storage, silent: true
      })
      notification.onclick = () => window.focus()
    } catch {
      unsupported = true
      sync()
      show('ticketAlertFeedback', 'Browser notifications are unavailable. Follow this ticket here.')
    }
  }

  function observe(initial = false) {
    clearTimeout(timer)
    if (!background.enabled || !ticket) return
    const current = ticket
    const remaining = current.returnBy - current.serverTime
    const called = current.status === 'called'
    const remind = called && reminder.checked && remaining <= 30
    if (called && reminder.checked && remaining > 30) {
      // Recheck the ticket with the server before sending a deadline reminder.
      const delay = (remaining - 30) * 1000 - (performance.now() - checkedAt)
      timer = setTimeout(() => background.dispatchEvent(new Event('refresh')), Math.max(0, delay))
    }
    const now = {
      next: current.status === 'waiting' && current.ahead === 0,
      called, counter: current.counter, recall: current.recalledAt, remind, time: current.serverTime
    }
    const save = () => {
      if (ticket !== current || !background.enabled) return
      const prefs = read()
      if (!prefs.notify && !prefs.sound && !prefs.vibrate) return
      const before = prefs.last
      if (before?.time > now.time) return
      const body = !initial && before && message(before, now, current)
      localStorage.setItem(storage, JSON.stringify({ ...prefs, last: now }))
      if (body) deliver(body)
    }
    // A second copy of this ticket must see the first tab's claim before it plays a sound.
    if (navigator.locks) navigator.locks.request(storage, save)
    else save()
  }

  button.onclick = () => {
    sync()
    openDialog(dialog)
  }
  dialog.onchange = async event => {
    const control = event.target
    if (control === notify && notify.checked && window.Notification?.permission !== 'granted') {
      notify.disabled = true
      try { notify.checked = await Notification.requestPermission() === 'granted' }
      catch { unsupported = true }
      permission()
    }
    if (!ticket) return
    if (control === sound && sound.checked) {
      show('ticketAlertFeedback', '')
      chime()
    }
    if (control === vibrate && vibrate.checked) navigator.vibrate(100)
    if (control === notify && !notify.checked) notification?.close()
    const prefs = { notify: notify.checked, sound: sound.checked, vibrate: vibrate.checked, reminder: reminder.checked }
    localStorage.setItem(storage, JSON.stringify(prefs))
    sync()
    observe(true)
  }
  window.addEventListener('storage', event => {
    if (event.key !== storage) return
    sync()
    if (!read().last) observe(true)
  })
  window.addEventListener('pagehide', () => clearTimeout(timer))
  window.addEventListener('pageshow', event => {
    if (event.persisted && background.enabled) background.dispatchEvent(new Event('refresh'))
  })

  function update(data) {
    ticket = data
    checkedAt = performance.now()
    button.hidden = !ticket
    if (!ticket) {
      clearTimeout(timer)
      notification?.close()
      dialog.close()
      if (storage) localStorage.removeItem(storage)
      show('ticketAlertFeedback', '')
      return
    }
    storage = 'ticket-alerts:' + data.queue + ':' + data.id
    sync()
    observe()
    if (data.status === 'arrived' || data.returnElapsed) notification?.close()
  }
  return { background, update }
}
