import { staffNav } from '../components/staffNav.js'
import { mountAnnouncements } from '../components/announcements.js'
import { api } from '../api/api.js'
import { watch } from '../api/live.js'
import { mountQueueStats } from '../components/queueStats.js'
import { mountWaitingList } from '../components/waitingList.js'
import { renderChoices, renderQueuePicker } from '../components/choices.js'
import { icon } from '../components/icons.js'
import { renderShift } from '../components/shift.js'
import { mountArrivalScanner } from '../components/arrivals.js'
import { formatTime, label as ticketLabel, token } from '../shared/tickets.js'
import { $, show, run, setTicketState } from '../shared/ui.js'
import { confirmAction, openDialog } from '../shared/dialogs.js'
import { displayUrl, entryRestriction, queueTitle, queueUrl, selectedQueue } from '../shared/queueContext.js'
import { mountServiceControls, mountStaffTools } from './staffTools.js'

const ACTIONS = [
  ['arrive', 'arrive', 'Arrival recorded for'],
  ['manualArrival', 'arrive', 'Arrival recorded for'],
  ['complete', 'completed', 'Completed'],
  ['recall', 'recall', 'Recalled'],
  ['missed', 'missed', 'Marked missed'],
  ['cancel', 'cancelled', 'Cancelled']
]

function describeCounter(item, label) {
  const status = item.active
    ? label(item.active) + (item.status === 'called' ? ' called' : ' in service')
    : item.busy ? 'In use' : ''
  if (item.closed) return status ? status + ' · Closed' : 'Closed'
  if (item.paused) {
    const pause = item.resumeAt ? 'Paused until ' + formatTime(item.resumeAt) : 'Paused'
    return [status, pause, item.reason].filter(Boolean).join(' · ')
  }
  return status || 'Available'
}

function duration(seconds) {
  const minutes = String(Math.floor(seconds / 60)).padStart(2, '0')
  return minutes + ':' + String(seconds % 60).padStart(2, '0')
}

function recallHint(ticket, seconds) {
  if (ticket.recalledAt != null) return 'Already recalled'
  if (seconds === 180) return 'Restart the three-minute return window'
  if (seconds <= 0) return 'Restart the return window'
  const period = seconds % 60 === 0 ? seconds / 60 + '-minute' : seconds + '-second'
  return 'Restart the ' + period + ' return window'
}

function preferredQueue(queues) {
  const requested = new URLSearchParams(location.search).get('q')
  let remembered
  try { remembered = localStorage.getItem('lastStaffQueue') } catch {}
  return queues.find(item => item.id === requested)?.id ||
    queues.find(item => item.id === remembered)?.id || queues[0]?.id
}

export function mountStaff() {
  function showSignIn(message = '') {
    for (const id of ['desk', 'staffOperations', 'staffTools', 'profile', 'staffNotice', 'queuePicker', 'queueState']) $(id).hidden = true
    $('staffHelp').hidden = true
    $('openGuide')?.remove()
    document.querySelector('[data-open="helpDialog"]').hidden = false
    staffNav(null)
    $('reloadDesk').hidden = true
    $('login').hidden = false
    show('staffTitle', 'Staff sign-in')
    for (const id of ['staffQueueName', 'staffBranchName', 'singleQueueName']) show(id, '')
    show('receipt', '')
    show('connection', message)
    $('key').focus()
  }

  $('reloadDesk').onclick = () => location.reload()
  const signInButton = $('login').querySelector('button[type=submit]')

  async function openDashboard(session, demoKey) {
    if (session.role === 'product') return location.replace('/admin')
    const staffKey = demoKey || { username: session.username }
    const queue = preferredQueue(session.queues)
    if (!queue) {
      $('key').value = ''
      if (session.role === 'admin') return location.replace('/settings')
      await api.signOut(staffKey)
      throw Error('No active queues are assigned to your account. Ask your operator for access.')
    }
    const dashboard = await api.dashboard(staffKey, queue)
    $('key').value = ''
    $('login').hidden = true
    for (const id of ['desk', 'staffOperations', 'staffTools', 'profile', 'queueState']) $(id).hidden = false
    staffNav(session)
    if (session.username) {
      $('staffHelp').hidden = false
      const help = document.querySelector('[data-open="helpDialog"]')
      const guide = document.createElement('a')
      guide.id = 'openGuide'
      guide.className = help.className
      guide.href = '/help'
      guide.setAttribute('aria-label', 'Help center')
      guide.target = '_blank'
      guide.rel = 'noopener'
      guide.append(help.querySelector('svg').cloneNode(true))
      help.hidden = true
      help.after(guide)
    }
    show('staffTitle', 'Queue overview')
    show('connection', '')
    $('staffTitle').focus()
    mountDashboard(staffKey, dashboard, showSignIn, !demoKey)
  }

  $('login').onsubmit = event => {
    event.preventDefault()
    run(signInButton, async () => {
      const username = $('username').value.trim()
      const password = $('key').value
      const demoKey = username ? undefined : password
      const session = username ? await api.signIn(username, password) : await api.profile(demoKey)
      if (session.role === 'admin' && !new URLSearchParams(location.search).has('q')) {
        $('key').value = ''
        return location.replace('/settings')
      }
      await openDashboard(session, demoKey)
    })
  }

  if (new URLSearchParams(location.search).get('signin') === '1') {
    history.replaceState(null, '', '/staff')
    $('username').focus()
    return
  }
  void run(signInButton, async () => {
    try {
      await openDashboard(await api.profile())
    } catch (error) {
      if (error.status !== 401) throw error
    }
  })
}

function mountDashboard(staffKey, initialData, showSignIn, hasServerSession) {
  const renderStats = mountQueueStats('staffStats', 'total')
  let queue = initialData.queue
  let counter = initialData.counter
  let head, headNumber, activeVisit, snapshot
  let queueReady = false
  let savedPendingRefresh = false
  let scopeVersion = 0
  let metricsVersion = 0
  let signedOut = false
  let activeRequest = false
  let live
  let actionVersion = 0
  let metricsKey
  let metricsDue = 0
  let clock
  let sampledAt
  let assistedId
  let confirming
  let transferTarget
  let receiptTimer
  const voice = mountAnnouncements({ report: notify })

  function notify(message) {
    clearTimeout(receiptTimer)
    show('receipt', message)
    if (message) receiptTimer = setTimeout(() => show('receipt', ''), 3200)
  }

  function serverNow() {
    return snapshot.serverTime + Math.floor((performance.now() - sampledAt) / 1000)
  }

  const label = number => ticketLabel(number, snapshot?.ticketPrefix)
  const counterDescription = item => describeCounter(item, label)
  const list = mountWaitingList(id => {
    if (!queueReady || signedOut || !snapshot.waiting.some(ticket => ticket.id === id)) return
    assistedId = id
    renderAssistance()
    openDialog($('assistDialog'), 'search')
  }, matches => tools.updateShortcut(matches), label)

  function renderAssistance() {
    if (!assistedId) return
    const index = snapshot.waiting.findIndex(item => item.id === assistedId)
    const ticket = snapshot.waiting[index]
    if (!ticket) {
      if ($('assistDialog').open || confirming === 'assist') {
        $('assistDialog').close()
        if (confirming === 'assist') $('confirmDialog').close()
        notify('That ticket is no longer waiting.')
      }
      assistedId = undefined
      return
    }
    const source = ticket.source === 'visitor' ? 'Online' : 'Walk-in'
    const joined = ticket.joinedAt == null ? '' : ' · Joined at ' + new Date(ticket.joinedAt * 1000)
      .toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    $('assistForm').hidden = false
    show('assistTitle', 'Ticket ' + label(ticket.number ?? ticket.id))
    show('assistMeta', source + ' · Position ' + (index + 1) + joined)
    show('deferLabel', ticket.canDefer ? 'Defer once' : 'Already deferred')
    $('assistDefer').disabled = !ticket.canDefer
    $('assistShare').hidden = !tools.hasHandoff(assistedId)
  }

  function resetTools(sameQueue = false) {
    assistedId = undefined
    $('assistForm').hidden = true
    tools.reset({ keepHandoffs: sameQueue })
    service.reset()
    list.reset()
    if (!sameQueue) {
      metricsVersion++
      metricsKey = undefined
      renderShift()
      show('metricsMessage', '')
      show('shiftError', '')
    }
    for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close()
  }

  const scope = () => ({ queue, counter })
  async function load() {
    const epoch = scopeVersion
    const previous = snapshot
    const data = await api.dashboard(staffKey, queue, counter, previous?.waitingVersion)
    if (!data.waiting && previous && previous.waitingVersion === data.waitingVersion) data.waiting = previous.waiting
    return { epoch, data }
  }
  const chosenCounter = () => snapshot?.counters.find(item => item.id === counter)
  const storageKey = (purpose) => purpose + ':' + queue + (purpose === 'call' ? ':' + counter : '')

  function stopSession(message) {
    if (signedOut) return
    signedOut = true
    scopeVersion++
    live?.stop()
    clearTimeout(receiptTimer)
    clearInterval(clock)
    scanner.destroy()
    resetTools()
    list.destroy()
    tools.destroy()
    service.destroy()
    voice.destroy()
    $('announceAgain').onclick = null
    for (const id of ['queueChoices', 'branchChoices', 'counterChoices', 'transferChoices']) $(id).replaceChildren()
    $('queueSearch').oninput = null
    $('queueSearch').value = ''
    $('queueDialog').onclose = null
    $('counterSettingsForm').onsubmit = null
    $('counterSettingsForm').reset()
    $('counterSettings').onclick = null
    $('toggleCounterOpen').onclick = null
    $('pauseForm').onsubmit = null
    for (const id of ['out', 'add', 'call', 'pauseQueue', 'quickPauseCounter', 'assistDefer', 'assistLeave', 'assistShare', ...ACTIONS.map(([id]) => id)]) {
      $(id).onclick = null
    }
    updateLinks(selectedQueue())
    showSignIn(message)
  }

  function sessionError(error) {
    if (error.status === 404 || error.status === 410) $('reloadDesk').hidden = false
    if (![401, 403].includes(error.status)) return false
    stopSession(error.status === 403 ? 'You no longer have access to this queue. Sign in again.'
      : 'Your staff session ended. Sign in again to continue.')
    $('reloadDesk').hidden = error.status !== 403
    return true
  }

  async function withStaffRequest(operation, reconcileWrite = false) {
    if (signedOut || activeRequest) return
    actionVersion++
    activeRequest = true
    $('staffQueue').disabled = true
    $('staffBranch').disabled = true
    $('staffCounter').disabled = true
    try {
      return await operation()
    } catch (error) {
      if (sessionError(error)) return
      const uncertain = error.retryable && error.status !== 429
      if (reconcileWrite && uncertain) {
        pauseQueueControls()
        show('connection', 'Checking the current queue before you continue…')
      }
      if (uncertain ||
          (error.status === 409 && !['ARRIVAL_INVALID', 'ARRIVAL_COUNTER'].includes(error.code))) live?.retry(error)
      throw error
    } finally {
      activeRequest = false
      if (!signedOut) {
        $('staffQueue').disabled = false
        $('staffBranch').disabled = $('branchChoices').childElementCount < 2
        $('staffCounter').disabled = !queueReady
      }
    }
  }

  async function refreshTotals(force = false) {
    if (!snapshot || signedOut || !queueReady || document.hidden || !navigator.onLine) return
    const key = snapshot.metricsVersion
    const now = serverNow()
    if (!force && metricsKey === key && (now < metricsDue || snapshot.paused || snapshot.intake.state === 'ended')) return
    metricsKey = key
    metricsDue = now + 60
    const request = ++metricsVersion
    const end = now + 1
    try {
      const data = await api.metrics(staffKey, queue, end - 8 * 3600, end)
      if (signedOut || request !== metricsVersion) return
      renderShift(data)
      if (!data.completed && !data.missed && !data.interventions && !data.walkIns) metricsDue = Infinity
      show('metricsMessage', '')
      show('shiftError', '')
    } catch (error) {
      if (request !== metricsVersion || sessionError(error)) return
      show('metricsMessage', 'Could not refresh shift totals. Open Details to try again.')
      show('shiftError', 'Could not refresh shift totals. Select Refresh totals to try again.')
    }
  }

  const tools = mountStaffTools({
    label,
    getQueue: () => snapshot,
    issueJoinCode: () => withStaffRequest(async () => {
      const result = await api.joinCode(staffKey, queue)
      return { ...result, queue }
    }),
    refreshTotals: () => refreshTotals(true)
  })

  const service = mountServiceControls({
    notify,
    save: change => withStaffRequest(async () => {
      await api.intake(staffKey, { queue, ...change })
      await refreshAfterSave()
      return !signedOut
    })
  })

  const scanner = mountArrivalScanner(async code => {
    await withStaffRequest(async () => {
      const result = await api.checkIn(staffKey, { code, ...scope() })
      if (signedOut) return
      $('staffArrival').close()
      notify('Arrival recorded for ' + label(result.number ?? result.id) + '.')
      await refreshAfterSave()
      if (!signedOut && activeVisit?.status === 'arrived') $('complete').focus()
    })
  })

  function updateClock() {
    if (document.hidden || !snapshot) return
    const now = serverNow()
    if (queueReady && snapshot.waiting.length) list.tick(now)
    if (!activeVisit) return
    if (activeVisit.status === 'arrived') {
      show('activeStatus', 'Service time ' + duration(Math.max(0, now - activeVisit.arrivedAt)))
    } else {
      const remaining = activeVisit.returnBy - now
      show('activeStatus', remaining > 0 ? 'Return within ' + duration(remaining) : 'Return window ended')
    }
  }

  function renderControls() {
    const called = activeVisit?.status === 'called'
    const arrived = activeVisit?.status === 'arrived'
    const paused = Boolean(snapshot?.paused)
    const current = chosenCounter()
    const counterPaused = Boolean(current?.paused)
    const counterClosed = Boolean(current?.closed)
    const counterBusy = chosenCounter()?.busy && !activeVisit
    const intake = snapshot?.intake
    const ended = intake?.state === 'ended'
    const closing = intake?.state === 'draining'
    const blocked = entryRestriction(snapshot)
    const state = !queueReady ? (snapshot ? 'Offline' : 'Loading') : blocked?.label || 'Live'
    service.render(snapshot, queueReady)
    show('queueState', state)
    $('queueState').dataset.state = state.toLowerCase()
    const counterState = !queueReady ? state : counterClosed || ended ? 'Closed' : counterPaused ? 'Paused'
      : arrived ? 'In service' : called ? 'Called' : counterBusy ? 'In use' : paused ? 'Paused' : 'Available'
    show('counterState', counterState)
    $('counterState').dataset.state = counterState.toLowerCase()
    show('activeLabel', arrived ? 'Now serving' : 'Waiting for')
    show('nextLabel', head ? 'Up next' : 'No tickets')
    show('nextNumber', head ? label(headNumber) : '—')
    $('call').hidden = Boolean(activeVisit)
    $('transferTicket').hidden = !activeVisit
    $('cancel').hidden = !activeVisit
    $('counterVisit').hidden = !activeVisit
    $('counterMenu').disabled = !queueReady
    $('activeVisit').hidden = !activeVisit
    $('emptyCounter').hidden = Boolean(activeVisit)
    const canVerify = called && queueReady && !activeVisit.canMarkMissed
    $('openArrival').hidden = !canVerify
    $('verifyFromMenu').hidden = !called
    $('verifyFromMenu').disabled = !canVerify
    if ($('staffArrival').open) {
      if (called) scanner.setAvailability(queueReady, activeVisit)
      else $('staffArrival').close()
    }
    $('arrive').hidden = !called
    $('complete').hidden = !arrived
    $('announceAgain').hidden = !called
    $('announceAgain').disabled = !queueReady
    $('recall').hidden = !called
    $('missed').hidden = !called
    $('arrive').disabled = !queueReady
    $('complete').disabled = !queueReady
    $('cancel').disabled = !queueReady
    $('recall').disabled = !queueReady || activeVisit?.recalledAt != null
    $('missed').disabled = !queueReady || !activeVisit?.canMarkMissed
    $('pauseQueue').disabled = !queueReady
    $('quickPauseCounter').disabled = !queueReady || ended
    $('counterSettings').disabled = !queueReady || ended
    $('makeJoinCode').disabled = !queueReady || blocked
    if ($('makeJoinCode').disabled) tools.closeJoinQr()
    const pendingWalkIn = Boolean(sessionStorage.getItem(storageKey('walkIn')))
    $('add').disabled = !snapshot || !navigator.onLine || (blocked && !pendingWalkIn)
    show('addLabel', pendingWalkIn ? 'Retry walk-in' : 'Add walk-in')
    $('staffCounter').disabled = activeRequest || !queueReady
    const pauseText = paused ? 'Resume queue' : 'Pause queue'
    if ($('pauseLabel').textContent !== pauseText) {
      $('pauseQueue').querySelector('svg').replaceWith(icon(paused ? 'play' : 'pause'))
      show('pauseLabel', pauseText)
    }
    const counterPauseText = counterClosed ? 'Open counter' : counterPaused ? 'Resume counter' : 'Pause counter'
    if ($('quickPauseCounter').title !== counterPauseText) {
      const symbol = counterClosed ? 'power' : counterPaused ? 'play' : 'pause'
      $('quickPauseCounter').querySelector('svg').replaceWith(icon(symbol))
      $('quickPauseCounter').setAttribute('aria-label', counterPauseText)
      $('quickPauseCounter').title = counterPauseText
    }
    show('callLabel', head ? 'Call next · ' + label(headNumber) : 'Call next')
    $('call').disabled = !queueReady || !head || Boolean(activeVisit) || paused || ended || counterPaused || counterClosed || Boolean(counterBusy)
    let hint = ''
    if (ended) hint = 'Service has ended.'
    else if (counterClosed) hint = 'Open this counter to call the next ticket.'
    else if (paused || counterPaused) hint = paused ? 'New calls are paused for this queue.' : 'New calls are paused at this counter.'
    else if (counterBusy) hint = 'This counter is serving someone from another queue.'
    else if (closing && !head) hint = 'No more tickets to call.'
    show('callHint', hint)
    show('counterInstruction', hint || !queueReady ? '' : head ? 'Ready to call' : 'Waiting for visitors')

    const notices = []
    if (ended) notices.push('Service ended. Reopen it from Service controls.')
    else {
      if (closing) notices.push('New tickets stopped. Finish all visits before ending service.')
      else if (intake?.full) notices.push('Queue full. New tickets resume when a waiting place opens.')
      if (paused) notices.push('Queue paused. ' + (snapshot.message || 'Active visits can still finish.'))
      if (snapshot?.availability.blocked) notices.push('No counters are open. New tickets are on hold.')
      if (counterPaused || counterClosed) notices.push(current.label + ' · ' + counterDescription(current))
    }
    const notice = notices.join(' ')
    show('staffNotice', notice)
    $('staffNotice').hidden = !notice
    if (!activeVisit) {
      setTicketState($('activeVisit'), '')
      return
    }
    show('activeNumber', label(activeVisit.number ?? activeVisit.id))
    show('recallLabel', 'Recall ' + label(activeVisit.number ?? activeVisit.id))
    show('recallHint', recallHint(activeVisit, snapshot.returnSeconds))
    show('missedHint', activeVisit.canMarkMissed ? 'The return window has ended' : 'Available after the return window')
    show('cancelLabel', 'Cancel ticket ' + label(activeVisit.number ?? activeVisit.id))
    show('staffArrivalTitle', 'Verify ' + label(activeVisit.number ?? activeVisit.id))
    const event = arrived ? 'Arrival recorded at ' + formatTime(activeVisit.arrivedAt) : 'Called at ' + formatTime(activeVisit.calledAt)
    show('counterVisit', label(activeVisit.number ?? activeVisit.id) + ' · ' + event)
    setTicketState($('activeVisit'), activeVisit.canMarkMissed ? 'overdue' : activeVisit.status)
    show('activeTitle', 'Active ticket · ' + label(activeVisit.number ?? activeVisit.id))
    const deadline = called ? formatTime(activeVisit.returnBy) : ''
    const returnStatus = activeVisit.canMarkMissed
      ? 'Return window ended at ' + deadline + '. Mark the visitor arrived or missed.'
      : (activeVisit.recalledAt === null ? 'Return by ' : 'Recalled · return by ') + deadline
    show('counterDeadline', called ? returnStatus : '')
    updateClock()
  }

  function availableDestination(id) {
    return snapshot?.counters.find(item => item.id === id && id !== counter && !item.paused && !item.closed && !item.busy)
  }

  function renderTransfers() {
    if (!activeVisit) {
      $('transferChoices').replaceChildren()
      return
    }
    const options = snapshot.counters.filter(item => item.id !== counter).map(item => ({
      id: item.id, label: item.label, icon: 'counter', description: counterDescription(item),
      disabled: item.paused || item.closed || item.busy
    }))
    show('transferTitle', 'Transfer ' + label(activeVisit.number ?? activeVisit.id))
    show('transferHint', !options.length ? 'This queue has only one counter.'
      : options.some(option => !option.disabled) ? 'Choose a counter for this visit.'
        : 'No other counter is available. This list updates automatically.')
    renderChoices('transferChoices', options, null, transferTicket)
    if (transferTarget && !availableDestination(transferTarget)) {
      $('confirmDialog').close()
      notify('That counter is no longer available.')
    }
  }

  async function transferTicket(destination) {
    const target = availableDestination(destination)
    if (!target || !activeVisit || !queueReady || signedOut || activeRequest) return
    const { id, status } = activeVisit
    const number = label(activeVisit.number ?? id)
    const epoch = scopeVersion
    const timing = status === 'arrived' ? 'Service time will continue.'
      : activeVisit.canMarkMissed ? 'The return window has already ended.' : 'The return deadline will stay the same.'
    transferTarget = destination
    const confirmed = await confirmAction({
      title: 'Transfer ' + number + ' to ' + target.label + '?',
      description: 'This frees ' + chosenCounter().label + '. ' + timing,
      label: 'Transfer ticket'
    })
    transferTarget = undefined
    if (!confirmed || signedOut || !queueReady || epoch !== scopeVersion || activeVisit?.id !== id ||
        activeVisit.status !== status || !availableDestination(destination)) return

    await run($('counterMenu'), () => withStaffRequest(async () => {
      notify('Transferring ' + number + '…')
      try {
        await api.transfer(staffKey, { ...scope(), id, destination, requestId: token() })
      } catch (error) {
        notify('')
        if ([401, 403].includes(error.status)) throw error
        pauseQueueControls()
        live.retry(error)
        if (error.status && error.status < 500) throw error
        show('connection', 'Could not confirm the transfer. Checking the counter…')
        return
      }
      sessionStorage.removeItem(storageKey('call'))
      notify('Transferred ' + number + ' to ' + target.label + '.')
      await refreshAfterSave()
    }))
    if (signedOut) return
    renderControls()
    focusAfterAction($('call'), $('counterMenu'))
  }

  function render(data) {
    savedPendingRefresh = false
    const previous = chosenCounter()
    voice.selectQueue(data.queue)
    snapshot = data
    sampledAt = performance.now()
    queueReady = true
    $('reloadDesk').hidden = true
    counter = data.counter
    const current = chosenCounter()
    if (previous && (previous.revision !== current.revision || previous.paused !== current.paused ||
        previous.closed !== current.closed || data.intake.state === 'ended')) {
      if ($('counterSettingsDialog').open || confirming === 'counter') {
        $('counterSettingsDialog').close()
        if (confirming === 'counter') $('confirmDialog').close()
        notify('Counter settings changed. Review the current status.')
      }
    }
    head = data.waiting[0]?.id
    headNumber = data.waiting[0]?.number ?? head
    if (activeVisit?.id !== data.active?.id || activeVisit?.recalledAt !== data.active?.recalledAt ||
        activeVisit?.status !== data.active?.status) {
      scanner.reset()
      $('staffArrival').close()
      $('counterDialog').close()
      $('transferDialog').close()
      if (confirming === 'cancel' || transferTarget) $('confirmDialog').close()
    }
    activeVisit = data.active
    show('singleQueueName', queueTitle(data.label, data.location))
    show('staffBranchName', data.location)
    show('staffQueueName', data.label)
    $('staffBranch').title = data.location
    $('staffQueue').title = data.label
    show('accountLocation', data.location || data.label)
    show('shiftScope', (data.location || data.label) + ' · Last 8 hours')
    show('shiftWaiting', data.waiting.length)
    show('counterTitle', chosenCounter()?.label || 'Counter')
    show('counterActionsTitle', chosenCounter()?.label || 'Counter')
    show('joinQrLabel', data.joinCodeRequired ? 'Create join QR' : 'Join QR')
    show('joinPolicy', data.joinCodeRequired
      ? 'Visitors need the current join QR or staff assistance.'
      : 'Visitors can also use the reusable QR on the public display.')
    renderChoices('counterChoices', data.counters.map(item => ({
      id: item.id, label: item.label, icon: 'counter', description: counterDescription(item)
    })), counter, id => {
      if (id !== counter && queueReady) void switchScope(queue, id)
    })
    updateQueuePicker()
    tools.pruneHandoffs(data.waiting)
    renderTransfers()
    renderAssistance()
    renderStats({ count: data.waiting.length })
    renderControls()
    list.update(data.waiting, data.serverTime)
    void refreshTotals()
  }

  function pauseQueueControls() {
    queueReady = false
    list.disable()
    $('counterDialog').close()
    $('counterSettingsDialog').close()
    $('chooseCounterDialog').close()
    $('transferDialog').close()
    $('assistDialog').close()
    $('confirmDialog').close()
    service.reset()
    renderControls()
  }

  async function refreshAfterSave() {
    if (signedOut) return
    try {
      const { data, epoch } = await load()
      if (signedOut || epoch !== scopeVersion) return
      render(data)
      live.accept(data)
      show('connection', '')
    } catch (error) {
      if (signedOut || sessionError(error)) return
      pauseQueueControls()
      savedPendingRefresh = true
      show('connection', 'Saved. Refreshing the waiting list…')
      live.retry(error)
    }
  }

  function updateLinks(target = queue) {
    document.querySelector('.brand').href = queueUrl('/staff', target)
    $('settingsLink').href = queueUrl('/settings', target)
    $('visitorView').href = queueUrl('/', target)
    $('publicDisplay').href = displayUrl(target)
    $('openDisplay').href = displayUrl(target)
  }

  function updateQueuePicker() {
    if (!snapshot || signedOut) return
    $('singleQueue').hidden = snapshot.queues.length > 1
    $('queueSelectors').hidden = snapshot.queues.length < 2
    if (snapshot.queues.length < 2) return
    renderQueuePicker(snapshot.queues, queue, id => {
      if (id !== queue) void switchScope(id, undefined)
    })
  }

  function rememberQueue() {
    try { localStorage.setItem('lastStaffQueue', queue) } catch {}
    if (new URLSearchParams(location.search).has('q') && selectedQueue() !== queue) {
      history.replaceState(null, '', queueUrl('/staff', queue))
    }
  }

  async function switchScope(nextQueue, nextCounter) {
    if (activeRequest || signedOut) return
    live.stop()
    savedPendingRefresh = false
    const previous = scope()
    queueReady = false
    if (nextQueue !== queue) snapshot = undefined
    head = undefined
    activeVisit = undefined
    queue = nextQueue
    counter = nextCounter
    const epoch = ++scopeVersion
    resetTools(nextQueue === previous.queue)
    notify('')
    show('connection', 'Loading selected queue and counter…')
    renderStats({ count: 0 })
    renderControls()
    await withStaffRequest(async () => {
      try {
        const response = await load()
        if (epoch !== scopeVersion || signedOut) return
        updateLinks()
        render(response.data)
        if (queue !== previous.queue) rememberQueue()
        show('connection', '')
        startLive(response.data)
      } catch (error) {
        if (epoch !== scopeVersion || sessionError(error)) return
        queue = previous.queue
        counter = previous.counter
        scopeVersion++
        show('connection', 'Could not switch. Reconnecting to your previous queue…')
        startLive()
      }
    })
  }

  $('queuePicker').hidden = false
  $('queueSearch').oninput = updateQueuePicker
  $('queueDialog').onclose = () => {
    $('queueSearch').value = ''
    updateQueuePicker()
  }
  rememberQueue()
  $('staffQueue').disabled = false
  updateLinks()
  $('out').onclick = () => run($('out'), () => withStaffRequest(async () => {
    $('accountDialog').close()
    if (hasServerSession) {
      try {
        await api.signOut(staffKey)
      } catch (error) {
        if (error.status !== 401) throw Error('Could not sign out. Check your connection and try again.')
      }
    }
    stopSession()
  }))

  $('add').onclick = async () => {
    await run($('add'), () => withStaffRequest(addWalkIn, true))
    if (!signedOut) renderControls()
  }
  async function addWalkIn() {
    const storage = storageKey('walkIn')
    const key = sessionStorage.getItem(storage) || token()
    sessionStorage.setItem(storage, key)
    let data
    try {
      data = await api.walkIn(staffKey, key, queue)
    } catch (error) {
      if ([400, 403, 404, 409].includes(error.status)) sessionStorage.removeItem(storage)
      throw error
    }
    sessionStorage.removeItem(storage)
    if (signedOut) return
    notify('Walk-in added. Give the visitor ' + label(data.number ?? data.id) + '.')
    tools.setHandoff(data.number ?? data.id, key, queue, data.id)
    list.reveal(data.id)
    await refreshAfterSave()
  }

  function focusAfterAction(button, next) {
    if (document.activeElement !== document.body) return
    const target = [button, next, $('add')].find(control => !control.disabled && !control.closest('[hidden]'))
    target?.focus()
  }

  function playVisit(id) {
    const valid = () => !signedOut && queueReady && activeVisit?.id === id && activeVisit.status === 'called'
    if (valid()) void voice.speak(label(activeVisit.number ?? id), chosenCounter().label, undefined, valid)
  }

  $('announceAgain').onclick = async () => {
    if (!queueReady || activeVisit?.status !== 'called') return
    const id = activeVisit.id
    if (voice.target === 'staff') {
      voice.unlock()
      playVisit(id)
      return
    }
    await run($('announceAgain'), () => withStaffRequest(async () => {
      await api.announce(staffKey, { id, ...scope(), requestId: token() })
      notify('Announcement sent to the public display.')
    }))
    if (!signedOut) renderControls()
  }

  $('call').onclick = async () => {
    const output = voice.automatic
    if (output === 'staff') voice.unlock()
    const moveFocus = document.activeElement === $('call')
    await run($('call'), () => withStaffRequest(async () => {
      const storage = storageKey('call')
      const requestId = sessionStorage.getItem(storage) || token()
      sessionStorage.setItem(storage, requestId)
      let data
      try {
        data = await api.call(staffKey, { head, ...scope(), requestId, announce: output === 'display' })
      } catch (error) {
        if ([400, 403, 404, 409].includes(error.status)) sessionStorage.removeItem(storage)
        throw error
      }
      sessionStorage.removeItem(storage)
      notify('Called ' + label(data.number ?? data.id) + '.')
      await refreshAfterSave()
      if (output === 'staff') playVisit(data.id)
    }, true))
    if (signedOut) return
    renderControls()
    if (moveFocus) focusAfterAction($('call'), $('arrive'))
  }

  async function act(button, action, message, id) {
    const moveFocus = document.activeElement === $(button)
    const output = action === 'recall' && voice.automatic
    if (output === 'staff') voice.unlock()
    await run($(button), () => withStaffRequest(async () => {
      const data = await api.visit(staffKey, { id, action, ...scope(), announce: output === 'display' })
      if (['completed', 'missed', 'cancelled'].includes(action) && id === activeVisit?.id) {
        sessionStorage.removeItem(storageKey('call'))
      }
      notify(message + ' ' + label(data.number ?? data.id) + '.')
      await refreshAfterSave()
      if (output === 'staff') playVisit(id)
    }))
    if (signedOut) return
    renderControls()
    if (moveFocus) {
      const next = activeVisit ? $(activeVisit.status === 'arrived' ? 'complete' : 'arrive') : $('call')
      focusAfterAction($(button), next)
    }
  }

  for (const [button, action, message] of ACTIONS) {
    $(button).onclick = async () => {
      const id = activeVisit?.id
      if (!id || !queueReady || signedOut) return
      if (action === 'cancelled') {
        confirming = 'cancel'
        const confirmed = await confirmAction({
          title: 'Cancel ' + label(activeVisit.number ?? id) + '?',
          description: 'This closes the current visit and frees ' + chosenCounter().label + '.',
          label: 'Cancel ticket', danger: true
        })
        confirming = undefined
        if (!confirmed || signedOut || !queueReady || activeVisit?.id !== id) return
      }
      $('counterDialog').close()
      $('staffArrival').close()
      void act(button, action, message, id)
    }
  }
  $('assistShare').onclick = () => {
    if (!queueReady || !tools.hasHandoff(assistedId)) return
    $('assistDialog').close()
    tools.shareHandoff(assistedId)
  }
  for (const [button, action, message] of [
    ['assistDefer', 'defer', 'Deferred'],
    ['assistLeave', 'leave', 'Removed']
  ]) {
    $(button).onclick = async () => {
      const id = assistedId
      const ticket = snapshot?.waiting.find(item => item.id === id)
      if (!ticket || !queueReady || !$('assistDialog').open) return
      const number = label(ticket.number ?? id)
      const defer = action === 'defer'
      confirming = 'assist'
      const confirmed = await confirmAction({
        title: defer ? 'Defer ' + number + '?' : 'Remove ' + number + '?',
        description: defer
          ? 'This moves the ticket to the back of the queue, currently position ' + snapshot.waiting.length + '. A ticket can only be deferred once.'
          : 'This gives up the ticket’s place in line.',
        label: defer ? 'Defer once' : 'Remove ticket', danger: !defer
      })
      confirming = undefined
      if (!confirmed || signedOut || !queueReady || assistedId !== id) return
      if (defer && !snapshot.waiting.find(item => item.id === id)?.canDefer) return
      assistedId = undefined
      void act(button, action, message, id)
    }
  }

  async function setPause(button, options) {
    await run($(button), () => withStaffRequest(async () => {
      try {
        await api.pause(staffKey, { queue, ...options })
      } catch (error) {
        if ($('pauseDialog').open && ![401, 403].includes(error.status)) {
          show('pauseError', error.message)
          return
        }
        throw error
      }
      $('pauseDialog').close()
      notify(options.counter
        ? options.closed ? 'Counter closed.' : chosenCounter().closed ? 'Counter opened.'
          : options.paused ? 'Counter paused.' : 'Counter resumed.'
        : options.paused ? 'Queue paused.' : 'Queue resumed.')
      await refreshAfterSave()
    }))
    if (!signedOut) renderControls()
  }

  $('pauseQueue').onclick = () => {
    if (snapshot.paused) {
      $('serviceDialog').close()
      void setPause('pauseQueue', { paused: false })
    } else {
      $('pauseMessage').value = ''
      show('pauseError', '')
      openDialog($('pauseDialog'))
    }
  }
  $('pauseForm').onsubmit = event => {
    event.preventDefault()
    void setPause('confirmPause', { paused: true, message: $('pauseMessage').value.trim() })
  }
  async function changeCounter(button, { paused, closed = false, reason, durationMinutes }) {
    if (activeRequest || signedOut || !queueReady || snapshot.intake.state === 'ended') return
    const current = chosenCounter()
    const { available, allowJoinWhilePaused, paused: onBreak } = snapshot.availability
    const last = !current.paused && !current.closed && available === 1
    const stopsEntry = !available && current.paused && onBreak === 1 && closed && allowJoinWhilePaused
    const confirmLast = last && (paused || closed)
    $('counterDialog').close()
    $('counterSettingsDialog').close()
    if (closed || confirmLast) {
      const staysOpen = allowJoinWhilePaused && (paused || onBreak > 0)
      const message = ['Any active visit stays open.']
      if (confirmLast) message.unshift('This is the last open counter.')
      if (stopsEntry || (confirmLast && !staysOpen)) message.push('New tickets will stop until a counter reopens.')
      else if (confirmLast && !entryRestriction(snapshot)) message.push('Visitors can still join during the break.')
      confirming = 'counter'
      const confirmed = await confirmAction({
        title: (closed ? 'Close ' : 'Pause ') + current.label + '?',
        description: message.join(' '),
        label: closed ? 'Close counter' : 'Pause counter', danger: closed
      })
      confirming = undefined
      if (!confirmed || signedOut || !queueReady || current.id !== counter || activeRequest) return
    }
    await setPause(button, { counter, paused, closed, reason, durationMinutes, confirmLast, revision: current.revision ?? 0 })
  }

  $('quickPauseCounter').onclick = () => {
    const current = chosenCounter()
    void changeCounter('quickPauseCounter', { paused: !current.paused && !current.closed })
  }

  $('counterSettings').onclick = () => {
    const current = chosenCounter()
    $('counterSettingsForm').reset()
    show('counterSettingsTitle', current.label)
    show('counterSettingsState', counterDescription(current))
    $('breakFields').hidden = current.paused || current.closed
    $('saveCounterPause').hidden = Boolean(current.closed)
    show('saveCounterPause', current.paused ? 'Resume counter' : 'Pause counter')
    show('toggleCounterOpen', current.closed ? 'Open counter' : 'Close counter')
    $('toggleCounterOpen').classList.toggle('primary', Boolean(current.closed))
    $('toggleCounterOpen').classList.toggle('danger', !current.closed)
    show('counterSettingsHint', current.closed ? 'Open this counter to take new calls.'
      : 'Pausing or closing stops new calls at this counter. Any active visit stays open.')
    openDialog($('counterSettingsDialog'))
  }
  $('counterSettingsForm').onsubmit = event => {
    event.preventDefault()
    if (chosenCounter().closed) return
    const paused = !chosenCounter().paused
    void changeCounter('saveCounterPause', {
      paused, reason: paused ? $('counterReason').value.trim() : undefined,
      durationMinutes: paused && $('counterDuration').value ? $('counterDuration').valueAsNumber : undefined
    })
  }
  $('toggleCounterOpen').onclick = () => void changeCounter('toggleCounterOpen', {
    paused: false, closed: !chosenCounter().closed
  })

  function startLive(initial) {
    const epoch = scopeVersion
    live = watch({
      body: { view: 'staff', ...scope() },
      staffKey,
      initial,
      busy: () => activeRequest,
      offline() {
        pauseQueueControls()
        show('connection', 'Offline. The waiting list will refresh when you reconnect.')
      },
      async refresh() {
        const version = actionVersion
        const stale = () => signedOut || epoch !== scopeVersion || version !== actionVersion || activeRequest || !navigator.onLine
        try {
          const { data } = await load()
          if (stale()) return false
          render(data)
          show('connection', '')
          return data
        } catch (error) {
          if (stale() || sessionError(error)) return false
          pauseQueueControls()
          if (!savedPendingRefresh || !error.retryable) {
            show('connection', error.message + (error.retryable ? ' Retrying…' : ''))
          }
          throw error
        }
      }
    })
  }

  resetTools()
  render(initialData)
  startLive(initialData)
  clock = setInterval(() => {
    updateClock()
    if (snapshot && !document.hidden && (snapshot.metricsVersion !== metricsKey || serverNow() >= metricsDue)) {
      void refreshTotals()
    }
  }, 1000)
}
