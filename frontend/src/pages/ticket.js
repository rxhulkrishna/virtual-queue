import { api } from '../api/api.js'
import { $, show, run, poll, setTicketState } from '../shared/ui.js'
import { formatTime, label } from '../shared/tickets.js'

const outcomes = {
  completed: ['Visit complete', 'Thank you for visiting.'],
  missed: ['Turn missed', 'Ask staff for help or join the queue again.'],
  cancelled: ['Ticket cancelled', 'Ask staff if you need help.'],
  closed: ['Previous ticket closed', 'Ask staff for help or join the queue again.']
}

export function mountTicket() {
  const key = location.hash.slice(1)
  let lastChecked

  $('joinAgain').onclick = () => run($('joinAgain'), () => navigator.locks.request('join', () => {
    if (localStorage.ticket === key) localStorage.removeItem('ticket')
    location.assign('/')
  }))

  poll(() => api.ticket(key), data => {
    lastChecked = new Date()
    if (!outcomes[data.status] && !localStorage.ticket && !localStorage.pendingTicket) localStorage.ticket = key
    let title, detail
    if (data.status === 'waiting') {
      title = data.ahead ? 'You’re in line' : 'You’re next'
      detail = data.ahead + ' ahead of you'
    } else if (data.status === 'called') {
      title = 'You’ve been called'
      detail = data.returnElapsed
        ? 'Your return window ended. Check with staff at the counter.'
        : 'Please go to the main counter by ' + formatTime(data.returnBy) + '.'
    } else if (data.status === 'arrived') {
      title = 'Arrival recorded'
      detail = 'Staff will help you at the counter.'
    } else {
      const [outcomeTitle, outcomeDetail] = outcomes[data.status]
      title = outcomeTitle
      detail = outcomeDetail
      if (data.status === 'completed') detail += ' Completed at ' + formatTime(data.resolvedAt) + '.'
    }

    show('number', label(data.id))
    setTicketState($('ticketPanel'), data.returnElapsed ? 'overdue' : data.status)
    show('status', title)
    show('position', detail)
    show('serving', 'Now serving · ' + label(data.current))
    $('copy').disabled = false
    $('copy').hidden = false
    $('privateLinkNote').hidden = false
    $('joinAgain').hidden = !outcomes[data.status]
  }, (error, stop) => {
    if ([400, 404, 410].includes(error.status)) {
      stop()
      show('number', '')
      setTicketState($('ticketPanel'), 'unavailable')
      show('status', error.status === 410 ? 'Ticket link expired' : 'Ticket link unavailable')
      show('position', 'Check the full link or ask staff for help.')
      show('serving', '')
      show('connection', '')
      $('copy').hidden = true
      $('privateLinkNote').hidden = true
      $('joinAgain').hidden = false
    } else {
      show('connection', lastChecked
        ? 'Live updates paused. Last checked at ' + lastChecked.toLocaleTimeString() + '. Retrying…'
        : 'Unable to load ticket. Retrying…')
    }
    return true
  })

  window.onhashchange = () => location.reload()
  $('copy').onclick = () => run($('copy'), async () => {
    await navigator.clipboard.writeText(location.href)
    show('copy', 'Link copied')
    setTimeout(() => show('copy', 'Copy private link'), 2000)
  })
}
