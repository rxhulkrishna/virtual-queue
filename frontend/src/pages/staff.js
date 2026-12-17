import { api } from '../api/api.js'
import { mountQueueStats } from '../components/queueStats.js'
import { renderWaitingList } from '../components/waitingList.js'
import { mountArrivalScanner } from '../components/arrivals.js'
import { formatTime, label, token } from '../shared/tickets.js'
import { $, show, run, poll, setTicketState } from '../shared/ui.js'
import { displayUrl, queueTitle, selectedQueue, updateNavigation } from '../shared/queueContext.js'
import { mountStaffTools } from './staffTools.js'
import { mountStaffOperations } from './staffOperations.js'
import { mountCompanySetup, mountStaffActivation } from './companySetup.js'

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
  function showSignIn(message = '') {
    for (const id of ['desk', 'staffOperations', 'staffTools', 'out', 'staffNotice']) $(id).hidden = true
    $('login').hidden = false
    show('staffQueueName', 'Main counter')
    show('receipt', '')
    show('connection', message)
    $('key').focus()
  }

  const invitation = new URLSearchParams(location.hash.slice(1)).get('invite')
  window.addEventListener('hashchange', () => {
    if (new URLSearchParams(location.hash.slice(1)).has('invite') || !$('staffActivation').hidden) location.reload()
  })
  if (invitation !== null) mountStaffActivation(invitation, username => {
    show('staffTitle', 'Staff dashboard')
    showSignIn('Staff account activated. Sign in to continue.')
    $('username').value = username
  })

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
      mountDashboard(staffKey, session.queues, dashboard, showSignIn, session)
    })
  }
}

function mountDashboard(staffKey, queues, initialData, showSignIn, session) {
  const renderStats = mountQueueStats('staffStats', 'total')
  let queue = initialData.queue
  let counter = initialData.counter
  let head, headNumber, activeVisit, snapshot
  let lastChecked
  let savedRefreshPending = false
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
    operations.reset(true)
    resetCompany?.()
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

  const resetCompany = session.adminCompany ? mountCompanySetup(staffKey, withStaffRequest, async () => {
    const profile = await api.profile(staffKey)
    updateOptions($('staffQueue'), profile.queues, queue, item => queueTitle(item.label, item.location))
  }) : null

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
    getQueue: () => snapshot,
    issueJoinCode: () => withStaffRequest(async () => {
      const result = await api.joinCode(staffKey, queue)
      return { ...result, queue }
    }),
    refreshTotals
  })

  const operations = mountStaffOperations({
    saveIntake: details => withStaffRequest(async () => {
      const result = await api.intake(staffKey, { queue, ...details })
      const receipts = { close: 'Intake closed.', end: 'Service ended.', open: 'Intake opened.', capacity: 'Waiting capacity saved.' }
      show('receipt', receipts[details.action])
      await refreshAfterSave()
      return result
    }),
    reissueWalkIn: details => withStaffRequest(async () => {
      const result = await api.reissueWalkIn(staffKey, { queue, ...details })
      tools.setHandoff(result, details.key, queue)
      show('receipt', 'Tracking link replaced for ' + label(result.number) + '.')
      await refreshAfterSave()
      return result
    }),
    transferVisit: details => withStaffRequest(async () => {
      const result = await api.transfer(staffKey, { queue, ...details })
      const destination = snapshot?.counters.find(item => item.id === result.counter)?.label || result.counter
      show('receipt', 'Transferred ' + label(result.number) + ' to ' + destination + '.')
      await refreshAfterSave()
      return result
    })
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
    const intake = snapshot?.intake
    const serviceEnded = intake?.state === 'ended'
    const canAdmit = !paused && (!intake || (intake.state === 'open' && !intake.full))
    $('activeVisit').hidden = !activeVisit
    $('emptyCounter').hidden = Boolean(activeVisit)
    $('staffArrival').hidden = !called || !queueReady
    if (!called || !queueReady) scanner.reset()
    $('arrive').hidden = !called
    $('complete').hidden = !arrived
    $('recall').hidden = !called
    $('recallHint').hidden = !called || activeVisit?.recalledAt != null
    $('missed').hidden = !called
    $('arrive').disabled = !queueReady
    $('complete').disabled = !queueReady
    $('cancel').disabled = !queueReady
    $('recall').disabled = !queueReady || activeVisit?.recalledAt != null
    $('missed').disabled = !queueReady || !activeVisit?.canMarkMissed
    $('pauseQueue').disabled = !queueReady
    $('pauseCounter').disabled = !queueReady
    const joinCode = $('makeJoinCode')
    joinCode.disabled = !queueReady || serviceEnded
    const controlledEntry = Boolean(snapshot?.joinCodeRequired)
    joinCode.classList.toggle('button-primary', controlledEntry)
    joinCode.classList.toggle('button-secondary', !controlledEntry)
    const entryActions = $(controlledEntry ? 'staffQuickActions' : 'entrySignActions')
    if (joinCode.parentElement !== entryActions) entryActions.prepend(joinCode)
    tools.updatePreview(queueReady ? snapshot : undefined)
    const pendingWalkIn = Boolean(sessionStorage.getItem(storageKey('walkIn')))
    $('add').disabled = !snapshot || (!canAdmit && !pendingWalkIn)
    $('staffCounter').disabled = activeRequest || !queueReady
    $('assistForm').hidden = !head
    const assist = snapshot?.waiting.find(item => String(item.id) === $('assistTicket').value)
    $('assistDefer').disabled = !queueReady || !assist || assist.canDefer === false
    $('assistLeave').disabled = !queueReady || !assist
    show('pauseQueue', paused ? 'Resume queue' : 'Pause queue')
    show('pauseCounter', counterPaused ? 'Resume counter' : 'Pause counter')
    show('call', head ? 'Call next · ' + label(headNumber) : 'Call next')
    $('call').disabled = !queueReady || !head || Boolean(activeVisit) || paused || counterPaused || Boolean(counterBusy) || serviceEnded
    let hint = ''
    if (paused || counterPaused) hint = paused ? 'New calls are paused for this queue.' : 'New calls are paused at this counter.'
    else if (counterBusy) hint = 'This counter is serving someone from another queue.'
    else if (activeVisit && head) hint = 'Resolve the active ticket before calling the next person.'
    show('callHint', hint)
    show('emptyCounterTitle', serviceEnded ? 'Service ended' : counterBusy ? 'Counter in use' : counterPaused ? 'Counter paused'
      : head ? 'Ready for the next visitor' : 'No active ticket')
    show('counterInstruction', serviceEnded ? 'Open intake when you’re ready to serve again.'
      : counterBusy ? 'Choose another counter to serve this queue.'
      : counterPaused ? 'Resume this counter to call waiting tickets.'
        : head ? 'Call the next person from the waiting list.'
          : intake?.state === 'draining' ? 'Finish any remaining visits at other counters before ending service.'
            : 'Add a walk-in or wait for a visitor to join.')

    const notice = serviceEnded ? 'Service ended. Open intake to take new tickets.'
      : intake?.state === 'draining' ? 'Intake closed. Waiting tickets and active visits can still be served.'
      : paused
      ? 'Queue paused. ' + (snapshot.message || 'Active visits can still finish.')
      : counterPaused ? 'This counter is paused. You can still finish its active visit.'
        : intake?.full ? 'The waiting list is full. New tickets resume when space opens.' : ''
    show('staffNotice', notice)
    $('staffNotice').hidden = !notice
    operations.render(snapshot, queueReady)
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
    lastChecked = formatTime(Date.now() / 1000)
    savedRefreshPending = false
    counter = data.counter
    head = data.waiting[0]?.id
    headNumber = data.waiting[0]?.number ?? head
    if (activeVisit?.id !== data.active?.id || activeVisit?.recalledAt !== data.active?.recalledAt) scanner.reset()
    activeVisit = data.active
    tools.updateHandoff(data)
    show('staffQueueName', queueTitle(data.label, data.location))
    show('counterTitle', chosenCounter() ? 'At ' + chosenCounter().label : 'At the counter')
    show('joinPolicy', data.joinCodeRequired
      ? 'Visitors need a temporary join QR or staff assistance. The QR expires after five minutes. A new one replaces the previous code.'
      : 'Print a reusable sign for this queue. A temporary sign expires after five minutes.')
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

  function showRefreshStatus() {
    const message = savedRefreshPending ? 'Saved. Refreshing the waiting list…'
      : 'Reconnecting to the queue…'
    show('connection', lastChecked ? message + ' Last checked at ' + lastChecked + '.' : message)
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
      savedRefreshPending = true
      pauseQueueControls()
      showRefreshStatus()
    }
  }

  function updateLinks() {
    updateNavigation(queue)
    $('openDisplay').href = displayUrl(queue)
  }

  async function switchScope(nextQueue, nextCounter) {
    if (activeRequest || signedOut) return
    const previous = scope()
    queueReady = false
    snapshot = undefined
    lastChecked = undefined
    savedRefreshPending = false
    head = undefined
    activeVisit = undefined
    queue = nextQueue
    counter = nextCounter
    const epoch = ++scopeVersion
    tools.reset()
    operations.reset()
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
    if (session.token) await api.signOut(staffKey)
    stopSession()
  }))

  $('add').onclick = async () => {
    await run($('add'), () => withStaffRequest(async () => {
      const storage = storageKey('walkIn')
      const key = sessionStorage.getItem(storage) || token()
      sessionStorage.setItem(storage, key)
      const data = await api.walkIn(staffKey, key, queue)
      sessionStorage.removeItem(storage)
      show('receipt', 'Walk-in added. Give the visitor ' + label(data.number ?? data.id) + '.')
      if (data.trackingVersion === 0) tools.setHandoff(data, key, queue)
      await refreshAfterSave()
    }))
    if (!signedOut) renderControls()
  }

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
    showRefreshStatus()
    return true
  })
}
