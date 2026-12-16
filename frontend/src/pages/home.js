import { api } from '../api/api.js'
import { $, show, run, poll } from '../shared/ui.js'
import { token } from '../shared/tickets.js'
import { mountQueueStats } from '../components/queueStats.js'

export function mountHome() {
  const renderStats = mountQueueStats('homeStats', 'count', 'current')
  poll(api.summary, renderStats)

  function renderAction() {
    show('join', localStorage.ticket ? 'Reopen my ticket' :
      localStorage.pendingTicket ? 'Retry joining' : 'Join queue')
  }
  renderAction()
  window.addEventListener('storage', renderAction)
  window.addEventListener('pageshow', renderAction)
  $('join').onclick = () => run($('join'), async () => {
    await navigator.locks.request('join', async () => {
      if (!localStorage.ticket) {
        const key = localStorage.pendingTicket ||= token()
        try {
          await api.join(key)
          localStorage.ticket = key
          localStorage.removeItem('pendingTicket')
        } catch (error) {
          if (error.status === 410) {
            localStorage.ticket = key
            localStorage.removeItem('pendingTicket')
          } else {
            renderAction()
            throw error
          }
        }
      }
      location.assign('/ticket#' + localStorage.ticket)
    })
  })
}
