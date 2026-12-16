import { api } from '../api/api.js'
import { mountQueueStats } from '../components/queueStats.js'
import { renderWaitingList } from '../components/waitingList.js'
import { label, token } from '../shared/tickets.js'
import { $, show, run, poll } from '../shared/ui.js'

export function mountStaff() {
  $('help').hidden = true
  $('switch').href = '/'
  show('switch', 'Visitor view ↗')

  $('login').onsubmit = event => {
    event.preventDefault()
    run($('login').querySelector('button'), async () => {
      const staffKey = $('key').value
      const dashboard = await api.dashboard(staffKey)
      $('key').value = ''
      $('login').hidden = true
      $('desk').hidden = false
      mountDashboard(staffKey, dashboard)
    })
  }
}

function mountDashboard(staffKey, initialData) {
  const renderStats = mountQueueStats('staffStats', 'total', 'called')
  const load = () => api.dashboard(staffKey)
  let head

  function render({ current, waiting }) {
    head = waiting[0]?.id
    renderStats({ count: waiting.length, current })
    show('call', head ? 'Call next · ' + label(head) : 'Call next')
    $('call').disabled = !head
    renderWaitingList($('line'), waiting)
  }

  // The write succeeded. A failed read should only retry the dashboard refresh.
  async function refreshAfterSave() {
    try {
      render(await load())
      show('connection', '')
    } catch {
      head = undefined
      $('call').disabled = true
      show('connection', 'Saved. Refreshing the waiting list…')
    }
  }

  $('out').onclick = () => location.reload()
  $('add').onclick = () => run($('add'), async () => {
    const key = sessionStorage.walkIn ||= token()
    const data = await api.walkIn(staffKey, key)
    sessionStorage.removeItem('walkIn')
    show('receipt', 'Walk-in added. Give the visitor ' + label(data.id) + '.')
    await refreshAfterSave()
  })
  $('call').onclick = async () => {
    await run($('call'), async () => {
      const data = await api.call(staffKey, head)
      show('receipt', 'Called ' + label(data.id) + '.')
      await refreshAfterSave()
    })
    $('call').disabled = !head
  }

  render(initialData)
  poll(load, render)
}
