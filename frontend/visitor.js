import { api } from './api.js'
import { $, show, label, token, run, poll } from './ui.js'

export function mountHome() {
  poll(api.summary, data => {
    show('count', data.count)
    show('current', label(data.current))
  })
  if (localStorage.ticket) show('join', 'Reopen my ticket →')
  $('join').onclick = () => run($('join'), async () => {
    const key = await navigator.locks.request('join', () => localStorage.ticket ||= token())
    const data = await api.join(key)
    if (data.status === 'called') localStorage.removeItem('ticket')
    location.assign('/ticket#' + key)
  })
}

export function mountTicket() {
  const key = location.hash.slice(1)
  poll(() => api.ticket(key), data => {
    if (!localStorage.ticket && data.status === 'waiting') localStorage.ticket = key
    const called = data.status === 'called'
    show('number', label(data.id))
    show('status', called ? 'You’ve been called' : data.ahead ? 'You’re in line' : 'You’re next')
    show('position', called ? 'Please go to the main counter.' : data.ahead + ' ahead of you')
    show('serving', 'Now calling · ' + label(data.current))
    $('copy').disabled = false
  }, () => show('status', 'Unable to refresh'))
  window.onhashchange = () => location.reload()
  $('copy').onclick = () => run($('copy'), async () => {
    await navigator.clipboard.writeText(location.href)
    show('copy', 'Link copied')
    setTimeout(() => show('copy', 'Copy private link'), 2000)
  })
}
