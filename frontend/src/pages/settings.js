import { choicePicker } from '../components/choices.js'
import { api } from '../api/api.js'
import { icon } from '../components/icons.js'
import { mountTeam } from './identity.js'
import { mountConsole } from './console.js'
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
  let staffKey, settings, selected, session
  let saving = false
  let noticeTimer

  function accessLost(error) {
    if (![401, 403].includes(error.status)) return false
    $('settingsLayout').hidden = true
    staffNav(null)
    location.replace('/staff')
    return true
  }

  let currentPage, navigate, team
  let wizardIndex = 0
  let wizardLocation
  let wizardStaff = false
  const locationPicker = $('selectedLocation')

  function render() {
    const { locations, company, queues, counters } = settings
    show('accountLocation', company.label)
    show('orgName', company.label)
    const current = locations.find(item => item.id === selected) || locations[0]
    selected = current?.id
    choicePicker(locationPicker, 'Choose a location', 'pin', locations, selected)
    const localCounters = counters.filter(counter => counter.location === selected)
    const localQueues = queues.filter(queue => queue.location === selected)
    const queue = localQueues.find(item => item.enabled && item.id === selectedQueue()) ||
      localQueues.find(item => item.enabled) || queues.find(item => item.enabled)
    $('switch').hidden = !queue
    $('switch').href = queue ? queueUrl('/staff', queue.id) : '/staff'
    document.querySelector('.brand').href = '/settings'
    $('settingsLink').hidden = true
    $('staffNav').hidden = !queue
    if (currentPage === 'setup') return guide()
    if (!['locations','queues','counters'].includes(currentPage)) return
    show('settingsTitle', currentPage[0].toUpperCase() + currentPage.slice(1))
    const locationsPage = currentPage === 'locations'
    const queuePage = currentPage === 'queues'
    locationPicker.hidden = locationsPage || !locations.length
    $('addLocation').hidden = !locationsPage && Boolean(current)
    $('addQueue').hidden = !queuePage || !localCounters.length
    $('addCounter').hidden = locationsPage || !current || (queuePage && localCounters.length > 0)
    const hint = !current ? 'Add a location to start setting up counters and queues.'
      : queuePage && !localCounters.length ? 'Add a counter at this location before creating a queue.'
        : queuePage && !localQueues.length ? 'No queues at this location yet.'
          : currentPage === 'counters' && !localCounters.length ? 'No counters at this location yet.' : ''
    show('locationHint', hint)
    renderSettingsList(currentPage, locations, localQueues, localCounters, {
      edit, toggle, share: shareQueue,
      open: (id, page) => { selected = id; navigate(page) }
    })
  }

  function shareQueue(queue) {
    const location = settings.locations.find(item => item.id === queue.location)
    shareJoinQr(share, { queue: queue.id, label: queue.label, location: location.label, companyName: settings.company.label })
  }

  function guide() {
    const { locations, counters, queues } = settings
    const active = queues.find(q => q.enabled && q.location === wizardLocation) || queues.find(q => q.enabled)
    const place = locations.find(row => row.id === wizardLocation) ||
      locations.find(row => row.id === active?.location) || locations[0]
    wizardLocation = selected = place?.id
    const hasCounter = counters.some(c => c.location === selected)
    const ready = Boolean(active)
    const steps = [
      ['Location', 'Where do you serve visitors?', 'Add the first branch or service point for your company.', 'Add location', () => edit('location'), Boolean(place)],
      ['Counter', 'Set up a service counter', 'Give the counter a name that visitors can find at ' + (place?.label || 'this location') + '.', 'Add counter', () => edit('counter'), hasCounter],
      ['Queue', 'Connect a queue to your counter', 'Choose a ticket prefix, set entry rules and select the counters that serve this queue.', 'Add queue', () => edit('queue'), ready],
      ['Staff', 'Invite your team', 'Create staff accounts and assign queues. Each person sets their own password through a private invitation.', 'Manage staff', () => navigate('staff'), wizardStaff],
      ['Open service', 'Your queue is ready', 'Open the staff dashboard to manage service. Share a join QR with your visitors when you are ready to accept entries.', 'Open dashboard', () => { location.href = queueUrl('/staff', active.id) }, false]
    ]
    const first = steps.findIndex(step => !step[5])
    wizardIndex = Math.max(first, Math.min(wizardIndex, ready ? 4 : first))
    $('guideProgress').replaceChildren(...steps.map(([label,,,,,done], i) => {
      const item = document.createElement('div')
      item.className = 'guideItem row'
      const marker = document.createElement('span')
      marker.append(done ? icon('check', 16) : String(i + 1))
      item.append(marker, label)
      if (wizardIndex === i) item.setAttribute('aria-current', 'step')
      if (done) item.classList.add('done')
      return item
    }))
    const [,title, hint, action, proceed] = steps[wizardIndex]
    show('guideTitle', title)
    show('guideHint', hint)
    show('guideNext', action)
    show('guideStep', 'Step ' + (wizardIndex + 1) + ' of ' + steps.length)
    $('guideNext').onclick = proceed
    $('guideSkip').hidden = wizardIndex < 3
    if (wizardIndex === 3) {
      show('guideSkip', 'Skip for now')
      $('guideSkip').onclick = () => { wizardIndex = 4; guide() }
    } else if (wizardIndex === 4) {
      show('guideSkip', active.joinCodeRequired ? 'View queues' : 'Print join QR')
      $('guideSkip').onclick = () => active.joinCodeRequired ? navigate('queues') : shareQueue(active)
    }
  }

  function announce(text) {
    clearTimeout(noticeTimer)
    show('settingsNotice', text)
    noticeTimer = setTimeout(() => show('settingsNotice', ''), 3200)
  }

  function section(page) {
    currentPage = page
    show('error', '')
    show('settingsNotice', '')
    if (page === 'staff') {
      if (team) team.refresh()
      else team = mountTeam(session, $('staffManagement'))
    }
    render()
    if (page === 'setup' && settings.queues.some(q => q.enabled)) {
      void api.platform(staffKey).then(data => {
        wizardStaff = data.accounts.some(a => a.role === 'staff' && !['disabled','archived'].includes(a.status))
        if (currentPage === 'setup') guide()
      }).catch(accessLost)
    }
  }

  locationPicker.onchange = () => {
    selected = locationPicker.value
    render()
  }
  $('finishLater').onclick = () => navigate('overview')
  async function save(action, value, create, notice) {
    if (saving) return
    saving = true
    try {
      settings = await api.settings(staffKey, { action, value, create, revision: settings.revision })
      if (action === 'location') {
        selected = value.id
        if (currentPage === 'setup') wizardLocation = selected
      }
      dialog.close()
      render()
      announce(notice)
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
    dialog.classList.toggle('editQueue', queue)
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
          $('settingCounters').querySelector('label:not([hidden]) input').focus()
          return
        }
      }
      void run($('saveSetting'), () => save(action, value, create, fields[action] + (create ? ' added.' : ' saved.')))
    }
    openDialog(dialog, 'main')
  }

  $('reloadSettings').onclick = $('reloadDraft').onclick = () => location.reload()
  $('editCompany').onclick = () => {
    $('accountDialog').close()
    edit('company', settings.company)
  }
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
      session = await api.profile()
      if (session.role !== 'admin') return location.replace('/staff')
      setTimeout(() => location.reload(), Math.max(0, session.expiresAt * 1000 - Date.now()))
      staffKey = { username: session.username }
      settings = await api.settings(staffKey)
      selected = settings.queues.find(queue => queue.id === selectedQueue())?.location
      staffNav(session, true)
      $('editCompany').hidden = false
      show('accountTitle', 'Company admin account')
      $('settingsLayout').hidden = false
      navigate = mountConsole({ session, content: $('settingsLayout'), empty: !settings.queues.some(q => q.enabled), onSection: section })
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
