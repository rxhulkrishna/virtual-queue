import { $, show, run } from '../shared/ui.js'
import { formatTime, label } from '../shared/tickets.js'
import { displayUrl, joinUrl, ticketUrl } from '../shared/queueContext.js'
import { confirmAction, copyLink, openDialog } from '../shared/dialogs.js'
import { createQrView } from '../components/arrivals.js'

export function mountStaffTools({ getQueue, issueJoinCode, refreshTotals }) {
  const dialog = $('shareDialog')
  const drawQr = createQrView($('shareQr'), () => show('shareStatus', 'The QR could not be loaded. You can still copy or open the link.'))
  const handoffs = new Map()
  let latestId
  let activeLink

  function share({ title, description, url, qrLabel, entry = false, reusable = false }) {
    $('joinPolicy').hidden = !entry
    $('temporaryQr').hidden = !reusable
    $('openDisplay').hidden = !entry
    $('handoffHint').hidden = entry
    show('shareLinkLabel', entry ? 'Open join page' : 'Open visitor ticket')
    show('shareTitle', title)
    show('shareDescription', description)
    show('shareStatus', '')
    activeLink = url
    $('shareLink').href = url
    openDialog(dialog)
    drawQr(url.href, qrLabel)
  }

  function shareHandoff(id) {
    const handoff = handoffs.get(id)
    if (handoff) share(handoff)
  }

  $('showHandoff').onclick = () => shareHandoff(latestId)
  $('copyShare').onclick = () => run($('copyShare'), () => {
    if (activeLink) return copyLink(activeLink.href, () => show('shareStatus', 'Link copied.'))
  })
  $('printShare').onclick = () => window.print()
  dialog.onclose = () => {
    if (dialog.open) return
    activeLink = undefined
    $('shareLink').removeAttribute('href')
    drawQr('', '')
  }

  $('makeJoinCode').onclick = () => {
    const { queue, joinCodeRequired } = getQueue()
    if (joinCodeRequired) return createTemporaryQr()
    $('openDisplay').href = displayUrl(queue)
    share({
      entry: true, reusable: true,
      title: 'Join this queue',
      description: 'Scan to open the join page. Visitors confirm before joining.',
      url: joinUrl(queue),
      qrLabel: 'Open the join page'
    })
  }
  $('temporaryQr').onclick = () => {
    dialog.close()
    createTemporaryQr()
  }

  function createTemporaryQr() {
    return run($('makeJoinCode'), async () => {
      const entry = await issueJoinCode()
      if (!entry) return
      const { queue, code, expiresAt } = entry
      $('openDisplay').href = displayUrl(queue, code, expiresAt)
      $('publicDisplay').href = displayUrl(queue, code, expiresAt)
      share({
        entry: true,
        title: 'Join this queue',
        description: 'Share this QR at the venue. It expires at ' + formatTime(expiresAt) + '.',
        url: joinUrl(queue, code),
        qrLabel: 'Open the join page'
      })
    })
  }

  $('cancelPause').onclick = () => $('pauseDialog').close()
  $('refreshMetrics').onclick = () => run($('refreshMetrics'), refreshTotals)

  return {
    closeJoinQr() {
      if (dialog.open && !$('joinPolicy').hidden) dialog.close()
    },
    hasHandoff: id => handoffs.has(id),
    shareHandoff,
    pruneHandoffs(waiting) {
      const ids = new Set(waiting.map(ticket => ticket.id))
      for (const id of handoffs.keys()) {
        if (id !== latestId && !ids.has(id)) handoffs.delete(id)
      }
    },
    setHandoff(number, key, queue, id) {
      latestId = id
      handoffs.set(id, {
        title: 'Walk-in ' + label(number),
        description: 'Give this ticket to the visitor. They can also use the number above without a phone.',
        url: ticketUrl(key, queue),
        qrLabel: 'Open walk-in ticket ' + label(number)
      })
      show('handoffLabel', 'Share walk-in ' + label(number))
      $('showHandoff').hidden = false
      shareHandoff(id)
    },
    reset({ keepHandoffs = false } = {}) {
      if (dialog.open) dialog.close()
      if ($('pauseDialog').open) $('pauseDialog').close()
      activeLink = undefined
      $('shareLink').removeAttribute('href')
      drawQr('', '')
      if (!keepHandoffs) {
        handoffs.clear()
        latestId = undefined
        $('showHandoff').hidden = true
        show('handoffLabel', '')
      }
    },
    destroy() {
      dialog.onclose = null
      for (const id of ['showHandoff', 'copyShare', 'printShare', 'makeJoinCode', 'temporaryQr', 'cancelPause', 'refreshMetrics']) {
        $(id).onclick = null
      }
    }
  }
}

export function mountServiceControls({ save, notify }) {
  let current
  let ready = false
  let draft
  const messages = {
    capacity: 'Waiting capacity saved.',
    close: 'New tickets stopped.',
    open: 'Service reopened.',
    end: 'Service ended.'
  }

  function render(data, queueReady) {
    ready = queueReady
    current = data?.intake
    $('serviceControls').disabled = !ready
    $('capacityCount').hidden = current?.capacity == null
    show('capacityCount', current?.capacity == null ? '' : '/ ' + current.capacity)
    if (!current) return
    const { state, capacity, full, revision } = current
    const waiting = data.waiting.length
    const active = data.counters.filter(item => item.active != null).length
    const ended = state === 'ended'
    const open = state === 'open'
    $('pauseQueue').hidden = ended
    show('pauseHint', data.paused ? 'Allow calls at available counters' : 'Pause calls and new tickets')
    show('capacityHint', capacity === null ? 'Unlimited' : waiting + ' of ' + capacity + ' waiting')
    $('closeIntake').hidden = !open
    $('openIntake').hidden = open
    show('openLabel', ended ? 'Reopen service' : 'Reopen intake')
    show('openHint', data.paused ? 'The queue will stay paused' : full ? 'New tickets will resume when space opens' : 'Accept online joins and walk-ins')
    $('endService').hidden = state !== 'draining'
    $('endService').disabled = !ready || waiting + active > 0
    show('endHint', waiting + active > 0
      ? waiting + ' waiting and ' + active + ' active across all counters'
      : 'All visits have finished')

    // Keep the revision captured when editing began, even as the dashboard polls.
    if (draft && !draft.saving && draft.revision !== revision) {
      if (draft.dialog) {
        show(draft.error, 'Another operator changed these settings. Close and reopen this form to review them.')
        $(draft.submit).disabled = true
      } else {
        $('confirmDialog').close()
        notify('Service settings changed. Review them before trying again.')
      }
    }
  }

  async function submit(change) {
    if (!ready || !draft || draft.revision !== current.revision) return
    const pending = draft
    await run($(pending.submit), async () => {
      try {
        pending.saving = true
        const saved = await save({ action: pending.action, revision: pending.revision, ...change })
        if (!saved) return
        if (pending.dialog) $(pending.dialog).close()
        notify(messages[pending.action])
      } catch (error) {
        if (!pending.dialog || !$(pending.dialog).open) throw error
        show(pending.error, error.message)
      } finally {
        pending.saving = false
      }
    })
    if (pending.dialog && $(pending.dialog).open) {
      $(pending.submit).disabled = !ready || current?.revision !== pending.revision
    }
  }

  function edit(action, dialog, submit, error) {
    draft = { action, revision: current.revision, dialog, submit, error }
    show(error, '')
    $(submit).disabled = false
    openDialog($(dialog))
  }
  $('editCapacity').onclick = () => {
    $('waitingLimit').value = current.capacity ?? ''
    edit('capacity', 'capacityDialog', 'saveCapacity', 'capacityError')
  }
  $('closeIntake').onclick = () => {
    $('intakeMessage').value = ''
    edit('close', 'closeIntakeDialog', 'confirmCloseIntake', 'closeIntakeError')
  }
  $('capacityForm').onsubmit = event => {
    event.preventDefault()
    const input = $('waitingLimit')
    void submit({ capacity: input.value === '' ? null : input.valueAsNumber })
  }
  $('closeIntakeForm').onsubmit = event => {
    event.preventDefault()
    void submit({ message: $('intakeMessage').value.trim() })
  }
  for (const dialog of ['capacityDialog', 'closeIntakeDialog']) {
    $(dialog).onclose = () => {
      if (draft?.dialog === dialog && !$(dialog).open) draft = undefined
    }
  }
  for (const [button, action] of [['openIntake', 'open'], ['endService', 'end']]) {
    $(button).onclick = async () => {
      const end = action === 'end'
      const label = end ? 'End service' : $('openLabel').textContent
      draft = { action, revision: current.revision, submit: 'serviceControls' }
      const confirmed = await confirmAction({
        title: label + '?',
        description: end
          ? 'The queue will stay closed until you reopen it. Ticket history will be preserved.'
          : $('openHint').textContent + '.',
        label
      })
      if (confirmed) await submit()
      draft = undefined
    }
  }
  function reset() {
    draft = undefined
    current = undefined
    ready = false
    $('capacityForm').reset()
    $('closeIntakeForm').reset()
    for (const id of ['serviceDialog', 'capacityDialog', 'closeIntakeDialog']) $(id).close()
  }
  return {
    render,
    reset,
    destroy() {
      for (const id of ['editCapacity', 'closeIntake', 'openIntake', 'endService']) $(id).onclick = null
      for (const id of ['capacityDialog', 'closeIntakeDialog']) $(id).onclose = null
      for (const id of ['capacityForm', 'closeIntakeForm']) $(id).onsubmit = null
    }
  }
}
