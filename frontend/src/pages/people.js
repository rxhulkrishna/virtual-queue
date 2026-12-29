import { api } from '../api/api.js'
import { companyRows, accountList, queueChoices, statuses, paginate } from '../components/accountList.js'
import { icon } from '../components/icons.js'
import { choicePicker } from '../components/choices.js'
import { openDialog, confirmAction, copyLink } from '../shared/dialogs.js'
import { $, show, run } from '../shared/ui.js'

const titles = { company: 'Add company', admin: 'Add company admin', staff: 'Add staff', assign: 'Change queues',
  edit: 'Edit account', rename: 'Rename company' }
const slug = text => text.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9]+/g, '-').slice(0, 64).replace(/^-|-$/g, '')
const actions = {
  disable: ['Disable account', 'Sign-in will be blocked, current sessions will end and outstanding links will expire.'],
  revoke: ['Sign out everywhere', 'All active sessions will end. This person can sign in again.'],
  enable: ['Restore account', 'Previous access will be restored. An unfinished setup will get a new invitation.'],
  archive: ['Archive account', 'This will remove access and retain historical records. You can restore the account later.'],
  reset: ['Reset password', 'A private password reset link will replace any previous one. It expires after 30 minutes.'],
  reissue: ['Reissue link', 'The previous invitation will stop working immediately.'],
  suspend: ['Suspend company', 'Staff and administrators will lose access. Visitors won’t be able to join.'],
  resume: ['Resume company', 'Company administrators, staff and visitors will regain access to active queues.']
}

export function mountTeam(session, container) {
  const heading = document.createElement('div')
  heading.className = 'row between wrap heading'
  const title = document.createElement('h1')
  title.textContent = 'Staff'
  const tools = document.createElement('div')
  tools.className = 'row'
  $('newStaff').hidden = false
  $('newStaff').disabled = true
  tools.append($('refreshProduct'), $('newStaff'))
  heading.append(title, tools)
  container.append(heading, $('productNotice'), $('companyDetail'))
  $('accountActions').hidden = true
  $('companyDetail').hidden = true
  show('productAccountsTitle', 'Staff accounts')
  show('productNotice', 'Loading staff…')
  const manager = mountPeople(session)
  void manager.refresh()
  return manager
}

export function mountPeople(session, initial) {
  const product = session.role === 'product'
  const key = { username: session.username }
  const editor = $('manageAccount')
  const invite = $('inviteDialog')
  const detail = $('accountActionsDialog')
  document.body.append(editor, invite, detail)
  let snapshot = initial
  let company
  const setStatus = choicePicker($('userStatus'), 'Filter by account status', 'person',
    Object.entries({ '': 'All statuses', ...statuses }).map(([id, label]) => ({ id, label })))
  let accountPage = 0
  let companyPage = 0
  let setCompanyStatus

  function renderAccounts() {
    const accounts = snapshot.accounts.filter(user => user.companyId === company.id && user.role === (product ? 'admin' : 'staff'))
    accountList(accounts, company.queues, viewUser, accountPage, next => {
      accountPage = next
      renderAccounts()
    })
  }

  function openCompany(id) {
    const url = new URL(location.href)
    url.searchParams.set('section', 'companies')
    if (id) url.searchParams.set('company', id)
    else url.searchParams.delete('company')
    history.pushState(null, '', url)
    resetFilters()
    render()
    $(company ? 'selectedCompany' : 'companiesHeading').focus()
  }

  if (product) {
    setCompanyStatus = choicePicker($('companyStatus'), 'Filter companies', 'filter', [
      { id: '', label: 'All statuses' }, { id: 'active', label: 'Active' }, { id: 'suspended', label: 'Suspended' }
    ])
    $('backCompanies').onclick = () => openCompany(null)
    $('companyStatus').onchange = () => { companyPage = 0; render() }
  }

  function render() {
    if (!snapshot) return
    if (product) {
      const id = new URL(location.href).searchParams.get('company')
      company = snapshot.companies.find(item => item.id === id)
      $('directoryHeading').hidden = $('newCompany').hidden = $('companyDirectory').hidden = !!company
      $('backCompanies').hidden = !company
      $('productEmpty').hidden = !!snapshot.companies.length
      $('productLayout').hidden = !snapshot.companies.length
      show('productCount', snapshot.companies.length)
      if (!company) {
        const search = $('companySearch').value.trim().toLowerCase()
        const status = $('companyStatus').value
        const filtered = snapshot.companies.filter(item =>
          (!status || item.suspended === (status === 'suspended')) &&
          (item.label + ' ' + item.id).toLowerCase().includes(search))
        const size = innerWidth <= 620 ? 5 : Math.max(2, Math.floor((innerHeight - 364) / 78))
        const rows = paginate('companyPager', filtered, companyPage, size, next => {
          companyPage = next
          render()
        })
        $('companyNotFound').hidden = !!rows.length
        companyRows(rows, snapshot.accounts, openCompany)
      }
    } else company = snapshot.companies[0]
    $('companyDetail').hidden = !company
    if (!company) return
    show('selectedCompany', company.label)
    const count = company.queues.filter(q => q.enabled).length
    const summary = company.suspended ? 'Suspended' : count + (count === 1 ? ' active queue' : ' active queues')
    show('queueSummary', product && company.id !== company.label ? company.id + ' · ' + summary : summary)
    $('newStaff').disabled = !count
    $('newAdmin').disabled = !!company.suspended
    if (product) {
      show('companyActionsTitle', company.label)
      $('toggleCompany').replaceChildren(icon(company.suspended ? 'play' : 'pause'),
        company.suspended ? 'Resume company' : 'Suspend company')
      $('toggleCompany').classList.toggle('danger', !company.suspended)
    }
    show('productHint', !product && !count ? 'Create a queue before adding staff.' : '')
    renderAccounts()
  }

  function resetFilters() {
    show('productNotice', '')
    $('userSearch').value = ''
    setStatus('')
    accountPage = 0
  }

  function problem(error) {
    if (error.status === 401) {
      location.replace(product ? '/admin' : '/staff')
      return
    }
    $('reloadProduct').hidden = !(error.status === 409 || error.retryable)
    show(editor.open ? 'manageError' : 'error', error.message)
    show('productNotice', '')
  }

  async function refresh() {
    try {
      const current = await api.platform(key)
      if (snapshot && (current.revision < snapshot.revision || document.querySelector('dialog[open]'))) return
      snapshot = current
      show('productNotice', '')
      render()
    } catch (error) { problem(error) }
  }

  function share(change, token, delivery) {
    const reset = change.action === 'reset'
    show('inviteTitle', reset ? 'Password reset link' : 'Account setup link')
    show('inviteLabel', reset ? 'Reset link' : 'Setup link')
    const instruction = delivery === 'sent' ? 'An email was sent to ' :
      delivery === 'failed' ? 'Email delivery failed. Share this link privately with ' : 'Share this link privately with '
    show('inviteInstructions', instruction + change.username + '. The link works once and expires in ' +
      (reset ? '30 minutes.' : '24 hours.'))
    show('copyInviteStatus', '')
    $('inviteLink').value = new URL('/setup#' + token, location.origin).href
    openDialog(invite, 'selectedCompany')
  }

  async function save(change) {
    show('manageError', '')
    try {
      const { setupToken, delivery, ...updated } = await api.platform(key, { ...change, revision: snapshot.revision })
      snapshot = updated
      resetFilters()
      if (change.action === 'company') {
        setCompanyStatus('')
        $('companySearch').value = ''
        companyPage = 0
        openCompany(change.companyId)
      } else render()
      if (setupToken) return share(change, setupToken, delivery)
      editor.close()
      const feedback = { revoke: 'All sessions ended.', archive: 'Account archived.', disable: 'Account disabled.',
        enable: 'Account restored.', assign: 'Queue access updated.', edit: 'Account updated.',
        suspend: 'Company suspended.', resume: 'Company access restored.', rename: 'Company name updated.' }
      show('productNotice', feedback[change.action])
      $('selectedCompany').focus()
    } catch (error) { problem(error) }
  }

  function edit(action, user) {
    const creating = action === 'company'
    const naming = creating || action === 'rename'
    const assigning = action === 'assign'
    const accounts = !assigning && action !== 'rename'
    const queues = assigning || action === 'staff'
    const username = $('newUsername')
    const id = $('newCompanyId')
    const form = $('accountForm')
    form.reset()
    show('manageTitle', titles[action])
    show('manageError', '')
    $('reloadProduct').hidden = true
    $('companyFields').hidden = id.disabled = $('newCompanyName').disabled = !naming
    $('accountFields').hidden = username.disabled = !accounts
    $('newFullName').disabled = $('newEmail').disabled = !accounts
    $('employeeId').disabled = product || !accounts
    $('employeeField').hidden = product
    $('chooseQueues').hidden = !queues
    $('usernameHelp').hidden = !accounts || !!user
    username.readOnly = !!user
    username.value = user?.username || ''
    id.readOnly = !creating
    id.value = creating ? '' : company.id
    $('newCompanyName').value = creating ? '' : company.label
    $('newFullName').value = user?.fullName || ''
    $('newEmail').value = user?.email || ''
    $('employeeId').value = user?.employeeId || ''
    let automatic = creating
    id.oninput = () => { automatic = !id.value }
    $('newCompanyName').oninput = () => { if (automatic) id.value = slug($('newCompanyName').value) }
    const hints = {
      company: 'The permanent company ID uses lowercase letters, numbers and hyphens.',
      rename: 'Existing links will keep working.',
      edit: 'The username stays the same.',
      assign: 'Saving signs ' + username.value + ' out on all devices.',
      staff: 'Choose the queues this staff member can serve.',
      admin: 'This administrator can manage all locations and queues at ' + company?.label + '.'
    }
    show('accountHint', hints[action])
    show('newUsernameLabel', creating ? 'First admin username' : 'Username')
    show('saveAccount', creating ? 'Create company' : assigning ? 'Save access' : user || naming ? 'Save changes' : 'Create account')
    if (queues) queueChoices(company.queues.filter(q => q.enabled), user?.queues || [])
    form.onsubmit = event => {
      event.preventDefault()
      const change = { action, companyId: creating ? id.value : company.id }
      if (action !== 'rename') change.username = username.value.trim()
      if (naming) change.label = $('newCompanyName').value.trim()
      if (accounts) {
        change.fullName = $('newFullName').value.trim()
        change.email = $('newEmail').value.trim()
        if (!product) change.employeeId = $('employeeId').value.trim()
      }
      if (queues) {
        change.queues = Array.from($('accountQueues').querySelectorAll(':checked'), input => input.value)
        if (!change.queues.length) {
          show('manageError', 'Select at least one queue.')
          $('accountQueues').querySelector('input')?.focus()
          return
        }
      }
      void run($('saveAccount'), () => save(change))
    }
    openDialog(editor, 'selectedCompany')
    const first = naming ? $('newCompanyName') : assigning ? $('accountQueues').querySelector('input') : user ? $('newFullName') : username
    first?.focus()
  }

  async function confirm(action, user) {
    const [label, description] = actions[action]
    const companyId = company.id
    const subject = user?.username || company.label
    const accepted = await confirmAction({ title: label + '?', description: subject + '. ' + description,
      label, danger: ['disable', 'archive', 'suspend', 'revoke'].includes(action) })
    if (!accepted || company?.id !== companyId) return
    const change = user ? { action, username: subject } : { action, companyId }
    await run($('confirmAction'), () => save(change))
  }

  function viewUser(user, scope) {
    show('personTitle', user.fullName || user.username)
    const info = $('personInfo')
    info.replaceChildren()
    const last = user.lastLoginAt ? new Date(user.lastLoginAt * 1000).toLocaleString() : 'Never'
    for (const line of [[user.username, statuses[user.status], user.employeeId].filter(Boolean).join(' · '),
      user.email, scope, 'Last sign-in · ' + last, (user.sessions || 0) + ' active sessions']) {
      if (!line) continue
      const p = document.createElement('p')
      p.textContent = line
      info.append(p)
    }
    const buttons = $('personActions')
    buttons.replaceChildren()
    function add(action, label = actions[action]?.[0]) {
      const button = document.createElement('button')
      button.className = 'choice'
      button.textContent = label
      if (['disable', 'archive'].includes(action)) button.classList.add('danger')
      button.onclick = () => titles[action] ? edit(action, user) : confirm(action, user)
      buttons.append(button)
    }
    if (['disabled', 'archived'].includes(user.status)) {
      add('enable')
      if (user.status === 'disabled') add('archive')
    } else {
      add('edit', 'Edit details')
      if (!product && company.queues.some(q => q.enabled)) add('assign', 'Change queues')
      if (user.status === 'active') {
        add('reset')
        if (user.sessions) add('revoke')
      } else add('reissue')
      add('disable')
      add('archive')
    }
    openDialog(detail, 'selectedCompany')
  }

  $('companySearch').oninput = () => {
    resetFilters()
    companyPage = 0
    render()
  }
  $('userSearch').oninput = $('userStatus').onchange = () => {
    accountPage = 0
    renderAccounts()
  }
  $('newCompany').onclick = () => edit('company')
  $('newAdmin').onclick = () => edit('admin')
  $('newStaff').onclick = () => edit('staff')
  $('renameCompany').onclick = () => edit('rename')
  $('toggleCompany').onclick = () => confirm(company.suspended ? 'resume' : 'suspend')
  $('reloadProduct').onclick = () => location.reload()
  $('refreshProduct').onclick = () => run($('refreshProduct'), refresh)
  invite.onclose = () => { $('inviteLink').value = '' }
  $('copyInvite').onclick = () => run($('copyInvite'), () =>
    copyLink($('inviteLink').value, () => show('copyInviteStatus', 'Link copied.')))
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && $(product ? 'productLayout' : 'companyDetail').getClientRects().length) void refresh()
  })
  window.addEventListener('resize', () => render())
  render()
  return { refresh, onSection(page) {
    if (page !== 'companies') return
    resetFilters()
    render()
  } }
}
