import { api } from '../api/api.js'
import { $, show, run, poll } from '../shared/ui.js'
import { label } from '../shared/tickets.js'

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
