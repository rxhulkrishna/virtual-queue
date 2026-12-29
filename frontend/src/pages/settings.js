import { api } from '../api/api.js'
import { renderChoices } from '../components/choices.js'
import { renderAssignments, renderSettingsList } from '../components/settingsList.js'
import { staffNav } from '../components/staffNav.js'
import { $, show, run } from '../shared/ui.js'
import { confirmAction, openDialog } from '../shared/dialogs.js'
import { queueUrl, selectedQueue } from '../shared/queueContext.js'
import { mountShareDialog, shareJoinQr } from './staffTools.js'

const fields = { company: 'Company', location: 'Location', counter: 'Counter', queue: 'Queue' }
const slug = text => text.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9]+/g, '-').slice(0, 64).replace(/^-|-$/g, '')
function queueId(company, location, name) {
  const parts = [company, location, slug(name)]
  if (parts.join('-').length <= 64) return parts.join('-')
  const shortened = parts.slice(0, 2).map(part => part.slice(0, 15).replace(/-$/, ''))
  return slug([...shortened, parts[2]].join('-'))
}

const optionalNumber = input => input.value ? Number(input.value) : null

export function mountSettings() {
  const { share } = mountShareDialog()
  const dialog = $('settingDialog')
  const form = $('settingForm')
  let staffKey, settings, selected
  let saving = false
  let noticeTimer

  function accessLost(error) {
    if (![401, 403].includes(error.status)) return false
    $('settingsLayout').hidden = $('companyHeading').hidden = true
    staffNav(null)
    location.replace('/staff')
    return true
  }

  function render() {
    const { locations, company, queues, counters } = settings
    show('accountLocation', company.label)
    show('companyName', company.label)
    $('settingsLayout').hidden = $('companyHeading').hidden = false
    const current = locations.find(item => item.id === selected) || locations[0]
    selected = current?.id
    const locationCounters = counters.filter(counter => counter.location === selected)
    const locationQueues = queues.filter(queue => queue.location === selected)
    const queue = locationQueues.find(item => item.enabled && item.id === selectedQueue()) ||
      locationQueues.find(item => item.enabled) || queues.find(item => item.enabled)
    $('switch').hidden = !queue
    $('switch').href = queue ? queueUrl('/staff', queue.id) : '/staff'
    document.querySelector('.brand').href = queue ? $('switch').href : '/settings'
    renderChoices('locationChoices', locations.map(item => ({
      ...item, icon: 'pin'
    })), selected, id => {
      selected = id
      render()
      $('locationName').focus()
    })

    const hasCounters = locationCounters.length > 0
    $('addLocation').classList.toggle('primary', !current)
    $('addCounter').classList.toggle('primary', !hasCounters)
    $('editLocation').hidden = $('counterSection').hidden = !current
    $('queueSection').hidden = !hasCounters
    $('editLocation').onclick = () => edit('location', current)
    show('locationName', current?.label || 'Add your first location')
    const hint = !current ? 'Each location has its own queues and counters. Start with the place visitors go for service.'
      : !hasCounters ? 'Add a counter where staff can serve visitors. Then create a queue for that counter.'
        : !locationQueues.length ? 'Add a queue and choose which counters will serve it.' : ''
    show('locationHint', hint)
    renderSettingsList(locationQueues, locationCounters, {
      edit, toggle,
      share: item => shareJoinQr(share, { queue: item.id, label: item.label, location: current.label })
    })
  }

  async function save(action, value, create, notice) {
    if (saving) return
    saving = true
    try {
      settings = await api.settings(staffKey, { action, value, create, revision: settings.revision })
      if (action === 'location') selected = value.id
      dialog.close()
      render()
      clearTimeout(noticeTimer)
      show('settingsNotice', notice)
      noticeTimer = setTimeout(() => show('settingsNotice', ''), 3500)
    } catch (error) {
      if (accessLost(error)) return
      const conflict = error.status === 409 || error.retryable
      if (dialog.open) {
        $('reloadDraft').hidden = !conflict
        show('settingError', error.message)
      } else {
        $('reloadSettings').hidden = !conflict
        show('error', error.message)
      }
    } finally {
      saving = false
    }
  }

  async function toggle(queue, button) {
    const title = queue.enabled ? 'Archive queue' : 'Restore queue'
    const description = queue.enabled
      ? 'Visitors won’t be able to join ' + queue.label + '. You can restore the queue and its links later.'
      : 'Restore access to ' + queue.label + ' with the same links and counter assignments?'
    if (await confirmAction({ title, description, label: title, danger: queue.enabled })) {
      await run(button, () => save('queue', { ...queue, enabled: !queue.enabled }, false,
        queue.enabled ? 'Queue archived.' : 'Queue restored.'))
    }
  }

  function edit(action, item) {
    if (saving) return
    const create = !item
    const queue = action === 'queue'
    const label = $('settingLabel')
    const id = $('settingId')
    form.reset()
    show('settingError', '')
    $('reloadDraft').hidden = true
    show('settingTitle', (create ? 'Add ' : 'Edit ') + action)
    show('settingLabelText', fields[action] + ' name')
    show('saveSetting', create ? 'Add ' + action : 'Save changes')
    label.value = item?.label || ''
    id.value = item?.id || ''
    id.readOnly = !create
    const hint = create ? 'Use lowercase letters, numbers and hyphens. This ID is permanent.' : 'This ID is permanent.'
    show('idHint', queue ? 'The queue ID appears in public links. ' + hint : hint)
    let automatic = create
    id.oninput = () => { automatic = !id.value }
    label.oninput = () => {
      if (automatic) id.value = queue && slug(label.value)
        ? queueId(settings.company.id, selected, label.value) : slug(label.value)
    }
    $('queueFields').hidden = $('queueFields').disabled = !queue
    if (queue) {
      const counters = settings.counters.filter(counter => counter.location === selected)
      const used = new Set(settings.queues.map(q => q.ticketPrefix))
      const next = Array.from('ABCDEFGHIJKLMNOPQRSTUVWXYZ').find(letter => !used.has(letter))
      $('settingPrefix').value = item?.ticketPrefix || next || 'A'
      $('settingSeconds').value = item?.returnSeconds ?? ''
      $('settingCapacity').value = item?.capacity ?? ''
      $('settingCode').checked = item?.joinCodeRequired || false
      $('settingPaused').checked = item?.allowJoinWhilePaused || false
      renderAssignments(counters, item?.counters ?? (counters.length === 1 ? [counters[0].id] : []))
    }
    form.onsubmit = event => {
      event.preventDefault()
      const value = { id: id.value, label: label.value.trim() }
      if (queue || action === 'counter') value.location = selected
      if (queue) {
        value.ticketPrefix = $('settingPrefix').value.toUpperCase()
        value.returnSeconds = optionalNumber($('settingSeconds'))
        value.capacity = optionalNumber($('settingCapacity'))
        value.joinCodeRequired = $('settingCode').checked
        value.allowJoinWhilePaused = $('settingPaused').checked
        value.enabled = item?.enabled ?? true
        value.counters = Array.from($('settingCounters').querySelectorAll(':checked'), input => input.value)
        if (!value.counters.length) {
          show('settingError', 'Choose at least one counter for this queue.')
          $('settingCounters').querySelector('input').focus()
          return
        }
      }
      void run($('saveSetting'), () => save(action, value, create, fields[action] + (create ? ' added.' : ' saved.')))
    }
    openDialog(dialog, 'locationName')
  }

  $('reloadSettings').onclick = $('reloadDraft').onclick = () => location.reload()
  $('editCompany').onclick = () => edit('company', settings.company)
  $('addLocation').onclick = () => edit('location')
  $('addCounter').onclick = () => edit('counter')
  $('addQueue').onclick = () => edit('queue')
  $('out').onclick = () => run($('out'), async () => {
    $('accountDialog').close()
    try {
      await api.signOut(staffKey)
      location.replace('/staff')
    } catch (error) {
      if (!accessLost(error)) throw error
    }
  })

  async function load() {
    try {
      const session = await api.profile()
      if (session.role !== 'admin') return location.replace('/staff')
      staffKey = { username: session.username }
      settings = await api.settings(staffKey)
      selected = settings.queues.find(queue => queue.id === selectedQueue())?.location
      staffNav(session, true)
      show('settingsNotice', '')
      render()
    } catch (error) {
      if (accessLost(error)) return
      show('settingsNotice', '')
      show('error', error.message)
      $('reloadSettings').hidden = false
    }
  }

  document.addEventListener('visibilitychange', async () => {
    if (document.hidden || !settings) return
    try { await api.profile(staffKey) } catch (error) { accessLost(error) }
  })
  void load()
}
