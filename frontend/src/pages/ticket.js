import { api } from '../api/api.js'
import { $, show, run, poll, setTicketState } from '../shared/ui.js'
import { formatTime, label } from '../shared/tickets.js'
import { queueUrl, selectedQueue, ticketStorage, updateNavigation } from '../shared/queueContext.js'
import { createQrView } from '../components/arrivals.js'

const outcomes = {
  completed: ['Visit complete', 'Thank you for visiting.'],
  missed: ['Turn missed', 'Ask staff for help or join the queue again.'],
  cancelled: ['Ticket cancelled', 'Ask staff if you need help.'],
  closed: ['Previous ticket closed', 'Ask staff for help or join the queue again.'],
  left: ['You left the queue', 'Join again if you still need help.']
}

function applicationServerKey(value) {
  const base64 = value.replaceAll('-', '+').replaceAll('_', '/')
  return Uint8Array.from(atob(base64), char => char.charCodeAt(0))
}

export function mountTicket() {
  $('ticketConnection').append($('connection'))
  const key = location.hash.slice(1)
  let queue = selectedQueue()
  let lastChecked
  let ticket
  let alertsEnabled = false
  let callNotification
  let pushPreparation
  let browserPush
  const updateQr = createQrView($('arrivalQr'), () => show('arrivalQrError', 'Use the code above if the QR is unavailable.'))
  const supportsPush = () => Boolean(ticket?.pushPublicKey && navigator.serviceWorker && window.PushManager)

  function renderAlerts(status, previous, returnElapsed) {
    const eligible = status === 'waiting' || status === 'called'
    const subscribed = alertsEnabled || ticket?.pushSubscribed
    const available = Boolean(window.Notification)
    $('callAlerts').hidden = (!available && !subscribed) || (!subscribed && status !== 'waiting') || !eligible
    show('callAlertHint', browserPush || ticket?.pushSubscribed
      ? 'Get a browser alert when you’re called, even after you close this tab.'
      : 'Get a browser alert when you’re called. Keep this ticket tab open.')
    if (!eligible || returnElapsed) {
      callNotification?.close()
      callNotification = undefined
    }
    if (alertsEnabled && previous === 'waiting' && status === 'called' && !returnElapsed) {
      try {
        callNotification = new Notification('It’s your turn', { body: 'Open your queue ticket for directions.' })
      } catch {
        alertsEnabled = false
        show('callAlertStatus', 'This browser couldn’t send an alert. Follow your ticket or the public display.')
        $('callAlerts').hidden = false
      }
    }
    const enabled = alertsEnabled || ticket?.pushSubscribed
    show('toggleCallAlerts', enabled ? 'Turn off call alerts' : 'Turn on call alerts')
    $('toggleCallAlerts').hidden = (!enabled && status !== 'waiting') || (!available && !ticket?.pushSubscribed)
  }

  function preparePush() {
    if (!supportsPush() || pushPreparation || ticket.status !== 'waiting') return
    const button = $('toggleCallAlerts')
    if (!ticket.pushSubscribed) button.disabled = true
    pushPreparation = navigator.serviceWorker.register('/call-alerts-sw.js')
      .then(() => navigator.serviceWorker.ready)
      .then(async ({ pushManager }) => {
        browserPush = { pushManager, subscription: await pushManager.getSubscription() }
      }).catch(() => {})
      .finally(() => {
        button.disabled = false
        renderAlerts(ticket?.status, undefined, ticket?.returnElapsed)
      })
  }

  $('toggleCallAlerts').onclick = () => run($('toggleCallAlerts'), async () => {
    if (alertsEnabled || ticket?.pushSubscribed) {
      if (ticket?.pushSubscribed) {
        await api.callAlerts(key, null)
        ticket.pushSubscribed = false
      }
      alertsEnabled = false
      callNotification?.close()
      callNotification = undefined
      show('callAlertStatus', 'Call alerts are off.')
      renderAlerts(ticket?.status)
      return
    }

    try {
      if (browserPush) {
        const subscription = browserPush.subscription || await browserPush.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: applicationServerKey(ticket.pushPublicKey)
        })
        browserPush.subscription = subscription
        await api.callAlerts(key, subscription.toJSON())
        ticket.pushSubscribed = true
        show('callAlertStatus', 'Call alerts are on for this ticket.')
      } else {
        if (await Notification.requestPermission() !== 'granted') {
          show('callAlertStatus', 'Allow notifications in your browser settings or follow this ticket for your turn.')
          return
        }
        alertsEnabled = true
        show('callAlertStatus', 'Call alerts are on for this open tab.')
      }
      renderAlerts(ticket.status)
    } catch {
      show('callAlertStatus', 'This browser couldn’t turn on alerts. Follow this ticket for your turn.')
    }
  })

  $('joinAgain').onclick = () => run($('joinAgain'), () => {
    const storage = ticketStorage(queue)
    return navigator.locks.request(storage.lock, () => {
      if (localStorage.getItem(storage.saved) === key) localStorage.removeItem(storage.saved)
      location.assign(queueUrl('/', queue))
    })
  })

  function render(data) {
    lastChecked = formatTime(Date.now() / 1000)
    const previous = ticket?.status
    ticket = data
    if (data.queue && data.queue !== queue) {
      queue = data.queue
      updateNavigation(queue)
    }
    const storage = ticketStorage(queue)
    if (!outcomes[data.status] && !localStorage.getItem(storage.saved) && !localStorage.getItem(storage.pending)) {
      localStorage.setItem(storage.saved, key)
    }
    show('ticketQueueName', data.label || 'Main counter')
    let title, detail
    if (data.status === 'waiting') {
      title = data.ahead ? 'You’re in line' : 'You’re next'
      detail = data.ahead + ' ahead of you'
    } else if (data.status === 'called') {
      title = 'You’ve been called'
      const destination = data.counterLabel || 'the main counter'
      detail = data.returnElapsed
        ? 'Your return window ended. Check with staff at ' + destination + '.'
        : 'Please go to ' + destination + ' by ' + formatTime(data.returnBy) + '.'
    } else if (data.status === 'arrived') {
      title = 'Arrival recorded'
      detail = data.counterLabel ? 'Staff will help you at ' + data.counterLabel + '.' : 'Staff will help you at the counter.'
    } else {
      const [outcomeTitle, outcomeDetail] = outcomes[data.status]
      title = outcomeTitle
      detail = outcomeDetail
      if (data.status === 'completed') detail += ' Completed at ' + formatTime(data.resolvedAt) + '.'
    }

    show('number', label(data.number ?? data.id))
    setTicketState($('ticketPanel'), data.returnElapsed ? 'overdue' : data.status)
    show('status', title)
    show('position', detail)
    const estimate = data.status === 'waiting' ? data.waitEstimate : null
    $('ticketEstimate').hidden = !estimate
    if (estimate) show('ticketEstimate', estimate.minMinutes === estimate.maxMinutes
      ? 'Estimated wait: about ' + estimate.minMinutes + ' min'
      : 'Estimated wait: ' + estimate.minMinutes + ' to ' + estimate.maxMinutes + ' min')
    renderAlerts(data.status, previous, data.returnElapsed)
    preparePush()
    show('serving', 'Now serving · ' + label(data.current))
    $('copy').disabled = false
    $('copy').hidden = false
    $('privateLinkNote').hidden = false
    $('joinAgain').hidden = !outcomes[data.status]
    $('manageTicket').hidden = !data.canLeave && !data.canDefer
    $('deferTicket').hidden = !data.canDefer
    $('leaveTicket').hidden = !data.canLeave
    $('ticketNotice').hidden = data.status !== 'waiting' || !data.paused
    show('ticketNotice', data.message ? 'Calling is paused. ' + data.message : 'Calling is paused. Your place is saved.')
    show('deferHint', data.canDefer && Number.isInteger(data.deferAhead)
      ? 'Defer once to move to the back. About ' + data.deferAhead + ' ahead of you.'
      : data.canDefer ? 'Defer once to move to the back of the queue.' : '')
    const arrivalCode = data.status === 'called' && !data.returnElapsed ? data.arrivalCode : ''
    if ($('arrivalCode').textContent !== (arrivalCode || '')) show('arrivalQrError', '')
    $('ticketArrival').hidden = !arrivalCode
    show('arrivalCode', arrivalCode || '')
    updateQr(arrivalCode, 'Arrival QR for your called ticket')
  }

  function onLoadError(error, stop) {
    if ([400, 404, 410].includes(error.status)) {
      stop()
      ticket = null
      const previouslyFocused = document.activeElement
      const expired = error.status === 410
      show('number', '')
      setTicketState($('ticketPanel'), 'unavailable')
      show('status', expired ? 'Ticket link expired' : 'Ticket link unavailable')
      show('position', expired ? 'Ask staff for help, or return to the queue for a new ticket.'
        : 'Open the full private link. Ask staff for help if you don’t have it.')
      show('serving', '')
      show('connection', '')
      $('copy').hidden = true
      $('privateLinkNote').hidden = true
      $('joinAgain').hidden = false
      $('manageTicket').hidden = true
      $('ticketArrival').hidden = true
      $('ticketNotice').hidden = true
      $('ticketEstimate').hidden = true
      renderAlerts()
      updateQr('', '')
      if (previouslyFocused?.closest('[hidden]')) $('joinAgain').focus()
    } else {
      show('connection', lastChecked
        ? 'Live updates paused. Last checked at ' + lastChecked + '. Retrying…'
        : 'Unable to load ticket. Retrying…')
    }
    return true
  }

  poll(() => api.ticket(key), render, onLoadError)

  for (const [id, action, confirmation] of [
    ['deferTicket', 'defer', 'Move to the back of the queue? You can defer only once.'],
    ['leaveTicket', 'leave', 'Leave the queue and give up your place?']
  ]) {
    $(id).onclick = async () => {
      if (!ticket || !window.confirm(confirmation)) return
      const moveFocus = document.activeElement === $(id)
      await run($(id), async () => render(await api.ticketAction(key, action)))
      if (moveFocus && document.activeElement === document.body) {
        const next = [$(id), $('leaveTicket'), $('joinAgain')].find(button => !button.closest('[hidden]') && !button.disabled)
        next?.focus()
      }
    }
  }

  window.onhashchange = () => location.reload()
  $('copy').onclick = () => run($('copy'), async () => {
    await navigator.clipboard.writeText(location.href)
    show('copy', 'Link copied')
    setTimeout(() => show('copy', 'Copy private link'), 2000)
  })
}
