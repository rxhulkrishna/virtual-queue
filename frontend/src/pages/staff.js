import { api } from '../api/api.js'
import { mountQueueStats } from '../components/queueStats.js'
import { renderWaitingList } from '../components/waitingList.js'
import { formatTime, label, token } from '../shared/tickets.js'
import { $, show, run, poll, setTicketState } from '../shared/ui.js'

export function mountStaff() {
  $('switch').href = '/'
  show('switch', 'Visitor view')

  $('login').onsubmit = event => {
    event.preventDefault()
    run($('login').querySelector('button'), async () => {
      const staffKey = $('key').value
      const dashboard = await api.dashboard(staffKey)
      $('key').value = ''
      $('login').hidden = true
      $('desk').hidden = false
      $('out').hidden = false
      $('staffTitle').focus()
      mountDashboard(staffKey, dashboard)
    })
  }
}

function mountDashboard(staffKey, initialData) {
  const renderStats = mountQueueStats('staffStats', 'total')
  const load = () => api.dashboard(staffKey)
  let head, activeVisit, queueReady

  function renderControls() {
    const called = activeVisit?.status === 'called'
    const arrived = activeVisit?.status === 'arrived'
    $('activeVisit').hidden = !activeVisit
    $('emptyCounter').hidden = Boolean(activeVisit)
    $('arrive').hidden = !called
    $('complete').hidden = !arrived
    $('recall').hidden = !called
    $('missed').hidden = !called
    $('arrive').disabled = !queueReady
    $('complete').disabled = !queueReady
    $('cancel').disabled = !queueReady
    $('recall').disabled = !queueReady || activeVisit?.recalledAt != null
    $('missed').disabled = !queueReady || !activeVisit?.canMarkMissed
    show('call', head ? 'Call next · ' + label(head) : 'Call next')
    $('call').disabled = !queueReady || !head || Boolean(activeVisit)
    show('callHint', activeVisit && head ? 'Resolve the active ticket before calling the next person.' : '')
    show('counterInstruction', head ? 'Call the next person when you’re ready.' : 'Add a walk-in or wait for a visitor to join.')
    if (!activeVisit) {
      setTicketState($('activeVisit'), '')
      return
    }
    show('activeNumber', label(activeVisit.id))
    const state = activeVisit.canMarkMissed ? 'overdue' : activeVisit.status
    setTicketState($('activeVisit'), state)
    show('activeTitle', 'Active ticket · ' + label(activeVisit.id))
    const deadline = called ? formatTime(activeVisit.returnBy) : ''
    const returnStatus = activeVisit.canMarkMissed
      ? 'Return window ended at ' + deadline + '. Mark the visitor arrived or missed.'
      : (activeVisit.recalledAt === null ? 'Return by ' : 'Recalled · return by ') + deadline
    show('activeStatus', called ? returnStatus : 'Arrival recorded · ' + formatTime(activeVisit.arrivedAt))
  }

  function render({ active, waiting }) {
    queueReady = true
    head = waiting[0]?.id
    activeVisit = active
    renderStats({ count: waiting.length })
    renderControls()
    renderWaitingList($('line'), waiting)
  }

  function pauseQueueControls() {
    queueReady = false
    renderControls()
  }

  // The write succeeded. A failed read should only retry the dashboard refresh.
  async function refreshAfterSave() {
    try {
      render(await load())
      show('connection', '')
    } catch {
      pauseQueueControls()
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
  function focusAfterAction(button, next) {
    if (document.activeElement !== document.body) return
    const target = [button, next, $('add')].find(control => !control.disabled && !control.closest('[hidden]'))
    target?.focus()
  }

  $('call').onclick = async () => {
    const moveFocus = document.activeElement === $('call')
    await run($('call'), async () => {
      const data = await api.call(staffKey, head)
      show('receipt', 'Called ' + label(data.id) + '.')
      await refreshAfterSave()
    })
    renderControls()
    if (moveFocus) focusAfterAction($('call'), $('arrive'))
  }

  const actions = [
    ['arrive', 'arrive', 'Arrival recorded for'],
    ['complete', 'completed', 'Completed'],
    ['recall', 'recall', 'Recalled'],
    ['missed', 'missed', 'Marked missed'],
    ['cancel', 'cancelled', 'Cancelled']
  ]
  for (const [button, action, message] of actions) {
    $(button).onclick = async () => {
      const moveFocus = document.activeElement === $(button)
      const id = activeVisit?.id
      if (!id || (action === 'cancelled' && !window.confirm('Cancel ticket ' + label(id) + '?'))) return
      await run($(button), async () => {
        await api.visit(staffKey, id, action)
        show('receipt', message + ' ' + label(id) + '.')
        await refreshAfterSave()
      })
      renderControls()
      if (moveFocus) {
        const next = activeVisit ? $(activeVisit.status === 'arrived' ? 'complete' : 'arrive') : $('call')
        focusAfterAction($(button), next)
      }
    }
  }

  render(initialData)
  poll(load, render, pauseQueueControls)
}
