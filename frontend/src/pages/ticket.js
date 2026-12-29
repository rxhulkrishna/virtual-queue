import { api } from '../api/api.js'
import { $, show, run, liveView, setTicketState } from '../shared/ui.js'
import { formatTime, label, waitText } from '../shared/tickets.js'
import { companyLabel, queueUrl, selectedQueue, ticketStorage } from '../shared/queueContext.js'
import { confirmAction, copyLink } from '../shared/dialogs.js'
import { visitorAlerts } from '../components/visitorAlerts.js'
import { createQrView } from '../components/arrivals.js'

const outcomes = {
  completed: ['Visit complete', 'Thank you for visiting.'],
  missed: ['Turn missed', 'Ask staff for help or join the queue again.'],
  cancelled: ['Ticket cancelled', 'Ask staff if you need help.'],
  closed: ['Previous ticket closed', 'Ask staff for help or join the queue again.'],
  left: ['You left the queue', 'Join again if you still need help.']
}

export function mountTicket() {
  const key = location.hash.slice(1)
  let queue = selectedQueue()
  const alerts = visitorAlerts()
  let lastChecked
  let ticket
  let fresh = false
  let confirming
  const updateQr = createQrView($('arrivalQr'), () => show('arrivalQrError', 'Use the code below if the QR is unavailable.'))

  $('joinAgain').onclick = () => run($('joinAgain'), () => {
    const storage = ticketStorage(queue)
    return navigator.locks.request(storage.lock, () => {
      if (localStorage.getItem(storage.saved) === key) localStorage.removeItem(storage.saved)
      location.assign(queueUrl('/', queue))
    })
  })

  function render(data) {
    const focused = document.activeElement
    lastChecked = new Date()
    show('brandName', companyLabel(data.companyName))
    show('ticketEstimate', waitText(data.estimatedWait))
    ticket = data
    fresh = true
    alerts.update(outcomes[data.status] ? null : data)
    const closeConfirmation = confirming && !data[confirming] && $('confirmDialog').open
    if (closeConfirmation) $('confirmDialog').close()
    if (data.queue && data.queue !== queue) {
      queue = data.queue
      document.querySelector('.brand').href = queueUrl('/', queue)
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

    const number = label(data.number ?? data.id, data.ticketPrefix)
    show('number', number)
    setTicketState($('ticketPanel'), data.returnElapsed ? 'overdue' : data.status)
    show('status', title)
    show('position', detail)
    show('ticketUpdate', number + '. ' + title + '. ' + detail)
    show('serving', outcomes[data.status] ? '' : 'Now serving · ' + label(data.current, data.ticketPrefix))
    $('copy').disabled = false
    $('copy').hidden = false
    $('privateLinkNote').hidden = false
    $('joinAgain').hidden = !outcomes[data.status]
    $('manageTicket').hidden = !data.canLeave && !data.canDefer
    $('deferTicket').hidden = !data.canDefer
    $('leaveTicket').hidden = !data.canLeave
    const countersStopped = data.availability?.available === 0
    $('ticketNotice').hidden = data.status !== 'waiting' || !(data.paused || countersStopped)
    show('ticketNotice', data.paused && data.message ? 'Calling is paused. ' + data.message
      : countersStopped ? 'No counters are calling tickets right now. Your place is saved.'
        : 'Calling is paused. Your place is saved.')
    show('deferHint', data.canDefer && Number.isInteger(data.deferAhead)
      ? 'Defer once to move to the back. About ' + data.deferAhead + ' ahead of you.'
      : data.canDefer ? 'Defer once to move to the back of the queue.' : '')
    const arrivalCode = data.status === 'called' && !data.returnElapsed ? data.arrivalCode : ''
    if ($('arrivalCode').textContent !== (arrivalCode || '')) show('arrivalQrError', '')
    $('ticketArrival').hidden = !arrivalCode
    show('arrivalCode', arrivalCode || '')
    updateQr(arrivalCode, 'Arrival QR for your called ticket')
    if (closeConfirmation || (focused?.closest('#manageTicket') && focused.closest('[hidden]'))) $('copy').focus()
  }

  function onLoadError(error) {
    show('ticketEstimate', '')
    fresh = false
    const focused = document.activeElement
    const closeConfirmation = confirming && $('confirmDialog').open
    if (closeConfirmation) $('confirmDialog').close()
    $('manageTicket').hidden = true
    $('ticketArrival').hidden = true
    $('ticketNotice').hidden = true
    show('serving', '')
    show('ticketUpdate', '')
    if (error.retryable === false) {
      ticket = null
      alerts.update(null)
      show('number', '')
      setTicketState($('ticketPanel'), 'unavailable')
      show('status', error.status === 410 ? 'Ticket link expired' : 'Ticket link unavailable')
      show('position', 'Check the full link or ask staff for help.')
      show('connection', '')
      $('copy').hidden = true
      $('privateLinkNote').hidden = true
      $('joinAgain').hidden = false
      updateQr('', '')
    } else {
      setTicketState($('ticketPanel'), 'unavailable')
      show('status', 'Ticket status unavailable')
      show('position', lastChecked ? 'Keep this page open. Check the public display or ask staff if your number has been called.' : '')
      const checked = lastChecked ? ' Last checked at ' + lastChecked.toLocaleTimeString() + '.' : ''
      show('connection', error.code === 'offline' ? 'You’re offline.' + checked + ' Live updates will resume when you reconnect.'
        : error.message + checked + ' Retrying…')
    }
    if (closeConfirmation || (focused?.closest('#private') && focused.closest('[hidden]'))) {
      ($('copy').hidden || $('copy').disabled ? $('status') : $('copy')).focus()
    }
    return true
  }

  const update = liveView({ view: 'ticket', key }, () => api.ticket(key), render, onLoadError, data => outcomes[data.status], alerts.background)

  for (const [id, action, permission] of [
    ['deferTicket', 'defer', 'canDefer'],
    ['leaveTicket', 'leave', 'canLeave']
  ]) {
    $(id).onclick = async () => {
      if (!fresh || !ticket?.[permission]) return
      const moveFocus = document.activeElement === $(id)
      const defer = action === 'defer'
      const position = Number.isInteger(ticket.deferAhead) ? ', currently position ' + (ticket.deferAhead + 1) : ''
      confirming = permission
      const confirmed = await confirmAction({
        title: defer ? 'Defer your turn?' : 'Leave the queue?',
        description: defer
          ? 'You’ll move to the back of the queue' + position + '. You can only defer once.'
          : 'You’ll give up your place in line.',
        label: defer ? 'Defer once' : 'Leave queue', danger: !defer
      })
      confirming = undefined
      if (!confirmed || !fresh || !ticket?.[permission]) return
      await run($(id), async () => update(await api.ticketAction(key, action)))
      if (moveFocus && document.activeElement === document.body) {
        const next = [$(id), $('leaveTicket'), $('joinAgain')].find(button => !button.closest('[hidden]') && !button.disabled)
        next?.focus()
      }
    }
  }

  window.onhashchange = () => location.reload()
  $('copy').onclick = () => run($('copy'), () => copyLink(location.href, () => {
    show('copyLabel', 'Link copied')
    setTimeout(() => show('copyLabel', 'Copy private link'), 2000)
  }))
}
