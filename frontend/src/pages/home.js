import { api } from '../api/api.js'
import { $, show, run, poll } from '../shared/ui.js'
import { token } from '../shared/tickets.js'
import { mountQueueStats } from '../components/queueStats.js'

export function mountHome() {
  const renderStats = mountQueueStats('homeStats', 'count', 'current')
  poll(api.summary, renderStats)

  if (localStorage.ticket) show('join', 'Reopen my ticket →')
  $('join').onclick = () => run($('join'), async () => {
    const key = await navigator.locks.request('join', () => localStorage.ticket ||= token())
    const data = await api.join(key)
    if (data.status === 'called') localStorage.removeItem('ticket')
    location.assign('/ticket#' + key)
  })
}
