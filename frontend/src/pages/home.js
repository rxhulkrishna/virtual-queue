import { api } from '../api/api.js'
import { $, show, run, liveView } from '../shared/ui.js'
import { label, token, waitText } from '../shared/tickets.js'
import { mountQueueStats } from '../components/queueStats.js'
import { companyLabel, entryRestriction, readJoinCode, selectedQueue, ticketStorage, ticketUrl } from '../shared/queueContext.js'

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
    const restriction = entryRestriction(snapshot)
    const needsCode = code ? !snapshot?.joinCodeValid : snapshot?.joinCodeRequired
    show('joinLabel', saved ? 'Reopen my ticket' : pending ? 'Retry joining' : 'Join queue')
    $('join').disabled = !saved && (!ready || Boolean((restriction || needsCode) && !pending))
    $('joinAssist').hidden = !ready || Boolean(restriction)
    const notice = restriction?.notice || (ready && needsCode && !saved && !pending
      ? 'Scan the current join QR at the venue or ask staff for a ticket.' : '')
    show('joinNotice', notice)
    $('joinNotice').hidden = !notice
  }

  const { code } = readJoinCode()
  liveView({ view: 'display', queue }, () => api.display(queue, code), data => {
    show('brandName', companyLabel(data.companyName))
    show('homeEstimate', waitText(data.estimatedWait))
    ready = true
    snapshot = data
    renderStats({ count: data.count, current: data.calls.length })
    show('boardTitle', data.label)
    show('homeLocation', data.location !== data.label ? data.location || '' : '')
    const state = entryRestriction(data)?.label || 'Open'
    show('homeState', state)
    $('homeState').dataset.state = state.toLowerCase()
    if (data.availability?.available === 0 && !entryRestriction(data)) {
      show('joinIntro', 'Counters are on a break. You can join now and wait for service to resume.')
    } else {
      const numbers = data.calls.map(call => label(call.id, data.ticketPrefix))
      show('joinIntro', numbers.length ? 'Now serving ' + numbers.join(', ') : 'No active visits')
    }
    renderAction()
  }, error => {
    show('homeEstimate', '')
    ready = false
    snapshot = undefined
    const missing = error.status === 404 || error.status === 400
    show('homeState', error.code === 'offline' ? 'Offline' : 'Unavailable')
    $('homeState').dataset.state = 'offline'
    renderStats({ count: '—', current: '—' })
    show('joinIntro', missing ? 'Queue not found.' : 'Queue status is unavailable.')
    renderAction()
    show('connection', missing ? 'Check your join link or ask staff for the current QR code.'
      : error.code === 'offline' ? 'Reconnect to check whether the queue is open.'
        : error.message + (error.retryable ? ' Retrying…' : ' Ask staff for help.'))
    return true
  })

  renderAction()
  window.addEventListener('storage', renderAction)
  window.addEventListener('pageshow', renderAction)
  window.addEventListener('hashchange', () => location.reload())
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
            // Keep uncertain submissions recoverable, even when the last place just filled.
            if ([400, 403, 404, 409].includes(error.status)) localStorage.removeItem(storage.pending)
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
