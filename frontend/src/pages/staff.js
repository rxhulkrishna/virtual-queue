import { api } from '../api/api.js'
import { mountQueueStats } from '../components/queueStats.js'
import { renderWaitingList } from '../components/waitingList.js'
import { mountArrivalScanner } from '../components/arrivals.js'
import { formatTime, label, token } from '../shared/tickets.js'
import { $, show, run, poll, setTicketState } from '../shared/ui.js'
import { displayUrl, queueTitle, queueUrl, selectedQueue } from '../shared/queueContext.js'
import { mountStaffTools } from './staffTools.js'

const ACTIONS = [
  ['arrive', 'arrive', 'Arrival recorded for'],
  ['complete', 'completed', 'Completed'],
  ['recall', 'recall', 'Recalled'],
  ['missed', 'missed', 'Marked missed'],
  ['cancel', 'cancelled', 'Cancelled']
]

function updateOptions(select, choices, selected, text) {
  const signature = JSON.stringify(choices.map(choice => [choice.id, text(choice)]))
  if (select.dataset.options !== signature) {
    select.dataset.options = signature
    select.replaceChildren(...choices.map(choice => new Option(text(choice), choice.id)))
  }
  if (selected != null) select.value = selected
}

export function mountStaff() {
  $('switch').href = queueUrl('/')
  show('switch', 'Visitor view')

  function showSignIn(message = '') {
    for (const id of ['desk', 'staffOperations', 'staffTools', 'out', 'staffNotice']) $(id).hidden = true
    $('login').hidden = false
    show('staffQueueName', 'Main counter')
    show('receipt', '')
    show('connection', message)
    $('key').focus()
  }

  $('login').onsubmit = event => {
    event.preventDefault()
    run($('login').querySelector('button'), async () => {
      const username = $('username').value.trim()
      const password = $('key').value
      const session = username ? await api.signIn(username, password) : await api.profile(password)
      const staffKey = session.token || password
      const queue = session.queues.find(item => item.id === selectedQueue())?.id || session.queues[0]?.id
      if (!queue) throw Error('This account has no queue access.')
      const dashboard = await api.dashboard(staffKey, queue)
      $('key').value = ''
      $('login').hidden = true
      for (const id of ['desk', 'staffOperations', 'staffTools', 'out']) $(id).hidden = false
      show('connection', '')
      $('staffTitle').focus()
      mountDashboard(staffKey, session.queues, dashboard, showSignIn, Boolean(session.token))
    })
  }
}

function mountDashboard(staffKey, queues, initialData, showSignIn, hasServerSession) {
  const renderStats = mountQueueStats('staffStats', 'total')
  let queue = initialData.queue
  let counter = initialData.counter
  let head, headNumber, activeVisit, snapshot
  let queueReady = false
  let scopeVersion = 0
  let metricsVersion = 0
  let signedOut = false
  let activeRequest = false
  let stopPoll

  const scope = () => ({ queue, counter })
  async function load() {
    const epoch = scopeVersion
    try {
      return { epoch, data: await api.dashboard(staffKey, queue, counter) }
    } catch (error) {
      error.scopeVersion = epoch
      throw error
    }
  }
  const chosenCounter = () => snapshot?.counters.find(item => item.id === counter)
  const storageKey = (purpose) => purpose + ':' + queue + (purpose === 'call' ? ':' + counter : '')

  function stopSession(message) {
    if (signedOut) return
    signedOut = true
    scopeVersion++
    stopPoll?.()
    scanner.reset()
    tools.reset()
    showSignIn(message)
  }

  function sessionError(error) {
    if (error.status !== 401) return false
    stopSession('Your staff session ended. Sign in again to continue.')
    return true
  }

  async function withStaffRequest(operation) {
    activeRequest = true
    $('staffQueue').disabled = true
    $('staffCounter').disabled = true
    try {
      return await operation()
    } catch (error) {
      if (!sessionError(error)) throw error
    } finally {
      activeRequest = false
      if (!signedOut) {
        $('staffQueue').disabled = false
        $('staffCounter').disabled = !queueReady
      }
    }
  }

  async function refreshTotals() {
    const epoch = scopeVersion
    const request = ++metricsVersion
    const end = Math.floor(Date.now() / 1000)
    try {
      const data = await api.metrics(staffKey, queue, end - 8 * 3600, end)
      if (epoch !== scopeVersion || signedOut || request !== metricsVersion) return
      show('shiftCompleted', data.completed)
      show('shiftMissed', data.missed)
      show('shiftInterventions', data.interventions)
      show('metricsMessage', '')
    } catch (error) {
      if (epoch !== scopeVersion || request !== metricsVersion || sessionError(error)) return
      show('metricsMessage', 'Could not refresh shift totals. Select Refresh totals to try again.')
    }
  }

  const tools = mountStaffTools({
    issueJoinCode: () => withStaffRequest(async () => {
      const result = await api.joinCode(staffKey, queue)
      return { ...result, queue }
    }),
    refreshTotals
  })

  const scanner = mountArrivalScanner(async code => {
    await withStaffRequest(async () => {
      const result = await api.checkIn(staffKey, { code, ...scope() })
      show('receipt', 'Arrival recorded for ' + label(result.number ?? result.id) + '.')
      await refreshAfterSave()
      if (!signedOut && activeVisit?.status === 'arrived') $('complete').focus()
    })
  })

  function renderControls() {
    const called = activeVisit?.status === 'called'
    const arrived = activeVisit?.status === 'arrived'
    const paused = Boolean(snapshot?.paused)
    const counterPaused = Boolean(chosenCounter()?.paused)
    const counterBusy = chosenCounter()?.busy && !activeVisit
    $('activeVisit').hidden = !activeVisit
    $('emptyCounter').hidden = Boolean(activeVisit)
    $('staffArrival').hidden = !called || !queueReady
    if (!called || !queueReady) scanner.reset()
    $('arrive').hidden = !called
    $('complete').hidden = !arrived
    $('recall').hidden = !called
    $('missed').hidden = !called
    $('arrive').disabled = !queueReady
    $('complete').disabled = !queueReady
    $('cancel').disabled = !queueReady
    $('recall').disabled = !queueReady || activeVisit?.recalledAt != null
    $('missed').disabled = !queueReady || !activeVisit?.canMarkMissed
    $('pauseQueue').disabled = !queueReady
    $('pauseCounter').disabled = !queueReady
    $('makeJoinCode').disabled = !queueReady
    const pendingWalkIn = Boolean(sessionStorage.getItem(storageKey('walkIn')))
    $('add').disabled = !snapshot || (paused && !pendingWalkIn)
    $('staffCounter').disabled = activeRequest || !queueReady
    $('assistForm').hidden = !head
    const assist = snapshot?.waiting.find(item => String(item.id) === $('assistTicket').value)
    $('assistDefer').disabled = !queueReady || !assist || assist.canDefer === false
    $('assistLeave').disabled = !queueReady || !assist
    show('pauseQueue', paused ? 'Resume queue' : 'Pause queue')
    show('pauseCounter', counterPaused ? 'Resume counter' : 'Pause counter')
    show('call', head ? 'Call next · ' + label(headNumber) : 'Call next')
    $('call').disabled = !queueReady || !head || Boolean(activeVisit) || paused || counterPaused || Boolean(counterBusy)
    let hint = ''
    if (paused || counterPaused) hint = paused ? 'New calls are paused for this queue.' : 'New calls are paused at this counter.'
    else if (counterBusy) hint = 'This counter is serving someone from another queue.'
    else if (activeVisit && head) hint = 'Resolve the active ticket before calling the next person.'
    show('callHint', hint)
    show('counterInstruction', head ? 'Call the next person when you’re ready.' : 'Add a walk-in or wait for a visitor to join.')

    const notice = paused
      ? 'Queue paused. ' + (snapshot.message || 'Active visits can still finish.')
      : counterPaused ? 'This counter is paused. You can still finish its active visit.' : ''
    show('staffNotice', notice)
    $('staffNotice').hidden = !notice
    if (!activeVisit) {
      setTicketState($('activeVisit'), '')
      return
    }
    show('activeNumber', label(activeVisit.number ?? activeVisit.id))
    const state = activeVisit.canMarkMissed ? 'overdue' : activeVisit.status
    setTicketState($('activeVisit'), state)
    show('activeTitle', 'Active ticket · ' + label(activeVisit.number ?? activeVisit.id))
    const deadline = called ? formatTime(activeVisit.returnBy) : ''
    const returnStatus = activeVisit.canMarkMissed
      ? 'Return window ended at ' + deadline + '. Mark the visitor arrived or missed.'
      : (activeVisit.recalledAt === null ? 'Return by ' : 'Recalled · return by ') + deadline
    show('activeStatus', called ? returnStatus : 'Arrival recorded · ' + formatTime(activeVisit.arrivedAt))
  }

  function render(data) {
    snapshot = data
    queueReady = true
    counter = data.counter
    head = data.waiting[0]?.id
    headNumber = data.waiting[0]?.number ?? head
    if (activeVisit?.id !== data.active?.id || activeVisit?.recalledAt !== data.active?.recalledAt) scanner.reset()
    activeVisit = data.active
    show('staffQueueName', queueTitle(data.label, data.location))
    show('counterTitle', chosenCounter() ? 'At ' + chosenCounter().label : 'At the counter')
    show('joinPolicy', data.joinCodeRequired
      ? 'Visitors need the current join QR or staff assistance.'
      : 'The public display has a reusable join QR. Create a time-limited QR for temporary use.')
    updateOptions($('staffCounter'), data.counters, counter, item => item.label + (item.paused ? ' (paused)' : item.active ? ' (serving ' + label(item.active) + ')' : item.busy ? ' (in use)' : ''))
    const previous = $('assistTicket').value
    const assistedId = data.waiting.find(item => String(item.id) === previous)?.id || data.waiting[0]?.id
    updateOptions($('assistTicket'), data.waiting, assistedId, item => label(item.number ?? item.id))
    renderStats({ count: data.waiting.length })
    renderControls()
    renderWaitingList($('line'), data.waiting)
  }

  function pauseQueueControls() {
    queueReady = false
    renderControls()
  }

  async function refreshAfterSave() {
    try {
      const { data, epoch } = await load()
      if (signedOut || epoch !== scopeVersion) return
      render(data)
      show('connection', '')
      void refreshTotals()
    } catch (error) {
      if (sessionError(error)) return
      pauseQueueControls()
      show('connection', 'Saved. Refreshing the waiting list…')
    }
  }

  function updateLinks() {
    $('switch').href = queueUrl('/', queue)
    $('publicDisplay').href = displayUrl(queue)
    $('openDisplay').href = displayUrl(queue)
  }

  async function switchScope(nextQueue, nextCounter) {
    if (activeRequest || signedOut) return
    const previous = scope()
    queueReady = false
    snapshot = undefined
    head = undefined
    activeVisit = undefined
    queue = nextQueue
    counter = nextCounter
    const epoch = ++scopeVersion
    tools.reset()
    show('receipt', '')
    show('connection', 'Loading selected queue and counter…')
    for (const id of ['shiftCompleted', 'shiftMissed', 'shiftInterventions']) show(id, '—')
    show('metricsMessage', '')
    renderWaitingList($('line'), [])
    renderStats({ count: 0 })
    renderControls()
    await withStaffRequest(async () => {
      try {
        const response = await load()
        if (epoch !== scopeVersion || signedOut) return
        updateLinks()
        render(response.data)
        show('connection', '')
        void refreshTotals()
      } catch (error) {
        if (epoch !== scopeVersion || sessionError(error)) return
        queue = previous.queue
        counter = previous.counter
        $('staffQueue').value = queue
        $('staffCounter').value = counter
        show('connection', 'Could not switch. Reconnecting to your previous queue…')
      }
    })
  }

  updateOptions($('staffQueue'), queues, queue, item => queueTitle(item.label, item.location))
  updateLinks()
  $('staffQueue').onchange = () => switchScope($('staffQueue').value, undefined)
  $('staffCounter').onchange = () => switchScope(queue, $('staffCounter').value)
  $('assistTicket').onchange = renderControls
  $('out').onclick = () => run($('out'), () => withStaffRequest(async () => {
    if (hasServerSession) await api.signOut(staffKey)
    stopSession()
  }))

  $('add').onclick = () => run($('add'), () => withStaffRequest(async () => {
    const storage = storageKey('walkIn')
    const key = sessionStorage.getItem(storage) || token()
    sessionStorage.setItem(storage, key)
    const data = await api.walkIn(staffKey, key, queue)
    sessionStorage.removeItem(storage)
    show('receipt', 'Walk-in added. Give the visitor ' + label(data.number ?? data.id) + '.')
    tools.setHandoff(data.number ?? data.id, key, queue)
    await refreshAfterSave()
  }))

  function focusAfterAction(button, next) {
    if (document.activeElement !== document.body) return
    const target = [button, next, $('add')].find(control => !control.disabled && !control.closest('[hidden]'))
    target?.focus()
  }

  $('call').onclick = async () => {
    const moveFocus = document.activeElement === $('call')
    await run($('call'), () => withStaffRequest(async () => {
      const storage = storageKey('call')
      const requestId = sessionStorage.getItem(storage) || token()
      sessionStorage.setItem(storage, requestId)
      let data
      try {
        data = await api.call(staffKey, { head, ...scope(), requestId })
      } catch (error) {
        if ([400, 403, 404, 409].includes(error.status)) sessionStorage.removeItem(storage)
        throw error
      }
      sessionStorage.removeItem(storage)
      show('receipt', 'Called ' + label(data.number ?? data.id) + '.')
      await refreshAfterSave()
    }))
    if (signedOut) return
    renderControls()
    if (moveFocus) focusAfterAction($('call'), $('arrive'))
  }

  async function act(button, action, message, id) {
    const moveFocus = document.activeElement === $(button)
    await run($(button), () => withStaffRequest(async () => {
      const data = await api.visit(staffKey, { id, action, ...scope() })
      if (['completed', 'missed', 'cancelled'].includes(action) && id === activeVisit?.id) {
        sessionStorage.removeItem(storageKey('call'))
      }
      show('receipt', message + ' ' + label(data.number ?? data.id) + '.')
      await refreshAfterSave()
    }))
    if (signedOut) return
    renderControls()
    if (moveFocus) {
      const next = activeVisit ? $(activeVisit.status === 'arrived' ? 'complete' : 'arrive') : $('call')
      focusAfterAction($(button), next)
    }
  }

  for (const [button, action, message] of ACTIONS) {
    $(button).onclick = () => {
      const id = activeVisit?.id
      if (!id || (action === 'cancelled' && !window.confirm('Cancel ticket ' + label(activeVisit.number ?? id) + '?'))) return
      void act(button, action, message, id)
    }
  }
  for (const [button, action, message, prompt] of [
    ['assistDefer', 'defer', 'Deferred', 'Move this ticket to the back of the queue?'],
    ['assistLeave', 'leave', 'Removed', 'Remove this ticket from the queue?']
  ]) {
    $(button).onclick = () => {
      const id = Number($('assistTicket').value)
      if (id && window.confirm(prompt)) void act(button, action, message, id)
    }
  }

  async function setPause(button, options) {
    await run($(button), () => withStaffRequest(async () => {
      try {
        await api.pause(staffKey, { queue, ...options })
      } catch (error) {
        if ($('pauseDialog').open && error.status !== 401) {
          show('pauseError', error.message)
          return
        }
        throw error
      }
      $('pauseDialog').close()
      show('receipt', options.counter
        ? options.paused ? 'Counter paused.' : 'Counter resumed.'
        : options.paused ? 'Queue paused.' : 'Queue resumed.')
      await refreshAfterSave()
    }))
    if (!signedOut) renderControls()
  }

  $('pauseQueue').onclick = () => {
    if (snapshot.paused) void setPause('pauseQueue', { paused: false })
    else {
      $('pauseMessage').value = ''
      show('pauseError', '')
      $('pauseDialog').showModal()
    }
  }
  $('pauseForm').onsubmit = event => {
    event.preventDefault()
    void setPause('confirmPause', { paused: true, message: $('pauseMessage').value.trim() })
  }
  $('pauseCounter').onclick = () => setPause('pauseCounter', { counter, paused: !chosenCounter()?.paused })

  render(initialData)
  void refreshTotals()
  stopPoll = poll(load, ({ data, epoch }) => {
    if (!signedOut && epoch === scopeVersion) render(data)
  }, error => {
    if (error.scopeVersion !== scopeVersion || sessionError(error)) return true
    pauseQueueControls()
  })
}
