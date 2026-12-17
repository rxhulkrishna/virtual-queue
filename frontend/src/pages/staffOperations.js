import { $, show, run } from '../shared/ui.js'
import { label, token } from '../shared/tickets.js'

const statuses = {
  open: 'Accepting new tickets.',
  draining: 'Intake closed. You can still call waiting tickets and finish visits.',
  ended: 'Service ended. Open intake when the queue is ready to serve again.'
}

const intakeActions = {
  close: ['Close intake', 'New tickets will pause. Waiting tickets and active visits can still be served.'],
  end: ['End service', 'This ends the queue’s current service. Ticket history remains available.']
}

const rejection = error => [400, 403, 404, 409].includes(error.status)
const dialogError = error => rejection(error) ? error.message : 'Could not confirm the change. Try again.'

export function mountStaffOperations({ saveIntake, reissueWalkIn, transferVisit }) {
  let snapshot
  let capacityDirty = false
  let capacityRevision
  let intakeDraft
  let walkIns
  let targets
  let reissueDraft
  let transferDraft
  const pendingReissue = new Map()
  const pendingTransfer = new Map()

  function updateChoices(select, choices, optionLabel) {
    const signature = JSON.stringify(choices.map(choice => [choice.id, optionLabel(choice)]))
    if (select.dataset.options === signature) return
    const previous = select.value
    select.dataset.options = signature
    select.replaceChildren(...choices.map(choice => new Option(optionLabel(choice), choice.id)))
    if (choices.some(choice => String(choice.id) === previous)) select.value = previous
  }

  function render(data, ready) {
    snapshot = data
    const intake = data?.intake
    $('intakeTools').hidden = !intake
    if (intake) {
      const { state, capacity, full, revision } = intake
      const waiting = data.waiting.length
      const active = data.counters.filter(item => item.active != null).length
      show('intakeStatus', state === 'open' && full ? 'Queue full. New tickets resume when space opens.' : statuses[state])
      show('intakeRemaining', state === 'draining' ? `${waiting} waiting and ${active} active across the queue.`
        : capacity === null ? 'Waiting capacity is unlimited.' : `${waiting} of ${capacity} waiting places used.`)
      show('changeIntake', state === 'open' ? 'Close intake' : 'Open intake')
      $('changeIntake').disabled = !ready
      $('endService').hidden = state !== 'draining'
      $('endService').disabled = !ready || waiting > 0 || active > 0
      $('waitingLimit').disabled = !ready
      $('saveCapacity').disabled = !ready
      if (!capacityDirty) {
        $('waitingLimit').value = capacity ?? ''
        capacityRevision = revision
      }
    }

    const active = data?.active
    walkIns = [...(data?.waiting ?? []), ...(active ? [active] : [])]
      .filter(ticket => ticket.source === 'walk-in' && Number.isInteger(ticket.trackingVersion))
    $('reissueTools').hidden = walkIns.length === 0
    $('reissueTicket').disabled = !ready
    $('openReissue').disabled = !ready
    updateChoices($('reissueTicket'), walkIns, ticket => label(ticket.number))

    targets = data?.counters.filter(counter => counter.id !== data.counter && !counter.busy && !counter.paused) ?? []
    $('openTransfer').hidden = !active || targets.length === 0
    $('openTransfer').disabled = !ready
  }

  for (const button of document.querySelectorAll('[data-close-staff-dialog]')) {
    button.onclick = () => button.closest('dialog').close()
  }

  function openIntakeDialog(action) {
    const [title, description] = intakeActions[action]
    intakeDraft = { action, revision: snapshot.intake.revision }
    show('intakeDialogTitle', title)
    show('intakeDialogDescription', description)
    show('confirmIntake', title)
    show('intakeError', '')
    $('intakeMessage').value = snapshot.intake.message || ''
    $('intakeDialog').showModal()
  }

  $('changeIntake').onclick = () => {
    if (snapshot.intake.state === 'open') openIntakeDialog('close')
    else void run($('changeIntake'), () => saveIntake({ action: 'open', revision: snapshot.intake.revision }))
  }
  $('endService').onclick = () => openIntakeDialog('end')
  $('intakeForm').onsubmit = event => {
    event.preventDefault()
    void run($('confirmIntake'), async () => {
      try {
        const result = await saveIntake({ ...intakeDraft, message: $('intakeMessage').value.trim() })
        if (result) $('intakeDialog').close()
      } catch (error) {
        show('intakeError', dialogError(error))
      }
    })
  }

  $('waitingLimit').oninput = () => { capacityDirty = true }
  $('capacityForm').onsubmit = event => {
    event.preventDefault()
    const input = $('waitingLimit')
    const capacity = input.value === '' ? null : input.valueAsNumber
    void run($('saveCapacity'), async () => {
      try {
        const result = await saveIntake({ action: 'capacity', revision: capacityRevision, capacity })
        if (!result) return
        capacityDirty = false
        capacityRevision = result.intake.revision
        input.value = result.intake.capacity ?? ''
      } catch (error) {
        if (error.status === 409) capacityDirty = false
        throw error
      }
    })
  }

  $('openReissue').onclick = () => {
    const ticket = walkIns.find(item => String(item.id) === $('reissueTicket').value)
    if (!ticket) return
    reissueDraft = ticket
    show('reissueTitle', 'Replace link for ' + label(ticket.number))
    show('reissueError', '')
    $('verifyClaim').checked = false
    $('reissueDialog').showModal()
  }
  $('reissueForm').onsubmit = event => {
    event.preventDefault()
    const ticket = reissueDraft
    const { id } = ticket
    const request = pendingReissue.get(id) || { id, key: token(), trackingVersion: ticket.trackingVersion, verified: true }
    void run($('confirmReissue'), async () => {
      pendingReissue.set(id, request)
      try {
        const result = await reissueWalkIn(request)
        if (!result) return
        pendingReissue.delete(id)
        $('reissueDialog').close()
        $('showHandoff').focus()
      } catch (error) {
        if (rejection(error)) pendingReissue.delete(id)
        show('reissueError', dialogError(error))
      }
    })
  }

  $('openTransfer').onclick = () => {
    const { active, counter } = snapshot
    transferDraft = { id: active.id, counter }
    const guidance = active.status === 'called' ? 'The visitor gets a new return deadline and arrival code.'
      : 'Continue the arrived visit at the destination counter.'
    show('transferTitle', 'Transfer ' + label(active.number))
    show('transferDescription', guidance)
    show('transferError', '')
    updateChoices($('transferTarget'), targets, item => item.label)
    $('transferDialog').showModal()
  }
  $('transferForm').onsubmit = event => {
    event.preventDefault()
    const targetCounter = $('transferTarget').value
    const identifier = `${transferDraft.id}:${transferDraft.counter}:${targetCounter}`
    const requestId = pendingTransfer.get(identifier) || token()
    void run($('confirmTransfer'), async () => {
      pendingTransfer.set(identifier, requestId)
      try {
        const result = await transferVisit({ ...transferDraft, targetCounter, requestId })
        if (!result) return
        pendingTransfer.delete(identifier)
        $('transferDialog').close()
        $('staffCounter').focus()
      } catch (error) {
        if (rejection(error)) pendingTransfer.delete(identifier)
        show('transferError', dialogError(error))
      }
    })
  }

  return {
    render,
    reset(clearRetries = false) {
      capacityDirty = false
      if (clearRetries) {
        pendingReissue.clear()
        pendingTransfer.clear()
      }
      for (const id of ['intakeDialog', 'reissueDialog', 'transferDialog']) $(id).close()
    }
  }
}
