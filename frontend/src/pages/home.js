import { api } from '../api/api.js'
import { $, show, run, poll } from '../shared/ui.js'
import { token } from '../shared/tickets.js'
import { mountQueueStats } from '../components/queueStats.js'
import { queueTitle, readJoinCode, selectedQueue, ticketStorage, ticketUrl } from '../shared/queueContext.js'

export function mountHome() {
  const queue = selectedQueue()
  const storage = ticketStorage(queue)
  const renderStats = mountQueueStats('homeStats', 'count', 'current')
  let snapshot
  let ready = false

  function renderAction() {
    const { code } = readJoinCode()
    const saved = localStorage.getItem(storage.saved)
    const pending = localStorage.getItem(storage.pending)
    const blocked = snapshot?.paused || (snapshot?.joinCodeRequired && !code)
    show('join', saved ? 'Reopen my ticket' : pending ? 'Retry joining' : 'Join queue')
    $('join').disabled = !saved && (!ready || Boolean(blocked && !pending))
    const notice = snapshot?.paused
      ? 'Joining is paused. ' + (snapshot.message || 'Ask staff when the queue will reopen.')
      : snapshot?.joinCodeRequired && !code ? 'Scan the current join QR at the venue or ask staff for a ticket.' : ''
    show('joinNotice', notice)
    $('joinNotice').hidden = !notice
  }

  poll(() => api.display(queue), data => {
    ready = true
    snapshot = data
    renderStats({ count: data.count, current: data.calls[0]?.id })
    show('boardTitle', data.label)
    show('joinIntro', 'Take a ticket for ' + queueTitle(data.label, data.location) + ' and follow your place in line.')
    renderAction()
  }, () => {
    ready = false
    renderAction()
  })

  renderAction()
  window.addEventListener('storage', renderAction)
  window.addEventListener('pageshow', renderAction)
  window.addEventListener('hashchange', renderAction)
  $('join').onclick = async () => {
    await run($('join'), async () => {
      await navigator.locks.request(storage.lock, async () => {
        let key = localStorage.getItem(storage.saved)
        if (!key) {
          key = localStorage.getItem(storage.pending) || token()
          localStorage.setItem(storage.pending, key)
          try {
            await api.join(key, queue, readJoinCode().code)
          } catch (error) {
            if (error.status !== 410) throw error
          }
          localStorage.setItem(storage.saved, key)
          localStorage.removeItem(storage.pending)
        }
        location.assign(ticketUrl(key, queue))
      })
    })
    renderAction()
  }
}
