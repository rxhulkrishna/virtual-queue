import { api } from '../api/api.js'
import { $, run, show } from '../shared/ui.js'
import { formatTime, token } from '../shared/tickets.js'

const NEW_LOCATION = ':new'

function readableSlug(label) {
  return label.normalize('NFKD').replace(/\p{Mark}/gu, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
}

async function counterId(label, existing) {
  if (existing) return existing.id
  const slug = readableSlug(label)
  if (/^[\p{Script=Latin}\p{Mark}\d\s-]+$/u.test(label) && slug && slug.length <= 64) return slug
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(label))
  const suffix = Array.from(new Uint8Array(hash, 0, 6), byte => byte.toString(16).padStart(2, '0')).join('')
  return (slug.slice(0, 49).replace(/-+$/, '') || 'counter') + '-' + suffix
}

export function mountStaffActivation(key, onActivated) {
  $('login').hidden = true
  $('staffActivation').hidden = false
  show('staffTitle', 'Activate staff account')
  show('staffQueueName', '')
  $('activationPassword').focus()
  $('staffActivation').onsubmit = event => {
    event.preventDefault()
    void run(event.submitter, async () => {
      const { username } = await api.activateStaff(key, $('activationPassword').value)
      $('activationPassword').value = ''
      $('staffActivation').hidden = true
      history.replaceState(null, '', location.pathname + location.search)
      onActivated(username)
    })
  }
}

export function mountCompanySetup(staffKey, withStaffRequest, onQueuesChanged) {
  const panel = $('companySetup')
  const locationSelect = $('companyLocation')
  let company
  let pendingInvite

  function report(message, id = 'companyStatus') {
    show(id, message)
    $(id).hidden = !message
  }

  function showLocationFields() {
    const newLocation = locationSelect.value === NEW_LOCATION
    $('companyNewLocation').hidden = !newLocation
    for (const id of ['companyLocationLabel', 'companyLocationId']) $(id).required = newLocation
  }

  function render(data) {
    company = data
    show('companyName', data.company)
    const previousLocation = locationSelect.value
    locationSelect.replaceChildren(...data.locations.map(item => new Option(item.label, item.id)),
      new Option('Add a location', NEW_LOCATION))
    if ([...locationSelect.options].some(option => option.value === previousLocation)) locationSelect.value = previousLocation
    showLocationFields()

    const previousQueues = new Set([...$('companyInviteOptions').querySelectorAll('input:checked')].map(input => input.value))
    $('companyInviteOptions').replaceChildren(...data.queues.map(item => {
      const input = document.createElement('input')
      input.type = 'checkbox'
      input.value = item.id
      input.checked = previousQueues.has(item.id)
      const label = document.createElement('label')
      label.className = 'staff-checkbox'
      label.append(input, item.locationLabel + ' / ' + item.label)
      return label
    }))
    $('companyForms').hidden = false
    $('companyInviteForm').hidden = !data.queues.length
  }

  function submit(button, operation, statusId) {
    void run(button, () => withStaffRequest(async () => {
      try {
        report('', statusId)
        await operation()
      } catch (error) {
        if (error.status === 401) throw error
        report(error.message, statusId)
      }
    }))
  }

  async function refresh() {
    render(await api.company(staffKey))
    await onQueuesChanged()
  }

  panel.hidden = false
  panel.ontoggle = () => {
    if (panel.open && !company) $('refreshCompany').click()
  }
  locationSelect.onchange = showLocationFields
  $('refreshCompany').onclick = () => submit($('refreshCompany'), refresh)
  $('companyQueueForm').onsubmit = event => {
    event.preventDefault()
    submit(event.submitter, async () => {
      const selected = company.locations.find(item => item.id === locationSelect.value)
      const location = selected?.id || $('companyLocationId').value.trim()
      const locationLabel = selected?.label || $('companyLocationLabel').value.trim()
      const names = $('companyCounters').value.split('\n').map(name => name.trim()).filter(Boolean)
      if (!names.length || names.some(name => name.length > 80) || names.length !== new Set(names).size) {
        throw Error('Enter distinct counter names of up to 80 characters, one per line.')
      }
      const knownCounters = company.queues.filter(item => item.location === location).flatMap(item => item.counters)
      const counters = await Promise.all(names.map(async label => ({ label, id: await counterId(label,
        knownCounters.find(counter => counter.label === label)) })))
      if (counters.length !== new Set(counters.map(counter => counter.id)).size) {
        throw Error('Choose counter names that differ by more than accents or punctuation.')
      }
      const result = await api.createCompanyQueue(staffKey, { location, locationLabel, counters,
        queue: $('companyQueueId').value.trim(), label: $('companyQueueLabel').value.trim() })
      $('companyQueueForm').reset()
      try { await refresh() } catch (error) {
        if (error.status === 401) throw error
        report('Queue created. Refresh company setup to reload the list.', 'companyQueueStatus')
        return
      }
      report('Queue created. Select ' + result.label + ' in the dashboard to manage it.', 'companyQueueStatus')
    }, 'companyQueueStatus')
  }

  $('companyInviteForm').onsubmit = event => {
    event.preventDefault()
    submit(event.submitter, async () => {
      const username = $('inviteUsername').value.trim().toLowerCase()
      const queues = [...$('companyInviteOptions').querySelectorAll('input:checked')].map(input => input.value).sort()
      if (!queues.length) throw Error('Select at least one queue for this invitation.')
      const signature = JSON.stringify([username, queues])
      if (pendingInvite?.signature !== signature) pendingInvite = { signature, key: token() }
      const result = await api.inviteStaff(staffKey, { username, queues, key: pendingInvite.key })
      const url = new URL('/staff', location.origin)
      url.hash = new URLSearchParams({ invite: pendingInvite.key }).toString()
      $('inviteLink').value = url.href
      const expiry = new Date(result.expiresAt * 1000).toLocaleDateString()
      show('inviteLinkHint', 'Share this link privately with ' + result.username + '. It expires ' + expiry + ' at ' + formatTime(result.expiresAt) + '.')
      $('companyInviteLink').hidden = false
      report('Invitation created.', 'companyInviteStatus')
    }, 'companyInviteStatus')
  }

  $('copyInvite').onclick = () => submit($('copyInvite'), async () => {
    await navigator.clipboard.writeText($('inviteLink').value)
    report('Invitation link copied.', 'companyInviteStatus')
  }, 'companyInviteStatus')

  return () => {
    panel.hidden = true
    panel.open = false
    panel.ontoggle = null
    $('companyForms').hidden = true
    $('companyQueueForm').reset()
    $('companyInviteForm').reset()
    $('inviteLink').value = ''
    $('companyInviteLink').hidden = true
    pendingInvite = undefined
    company = undefined
    report('')
    report('', 'companyQueueStatus')
    report('', 'companyInviteStatus')
  }
}
