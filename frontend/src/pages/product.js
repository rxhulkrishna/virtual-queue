import { api } from '../api/api.js'
import { accountList, queueChoices } from '../components/accountList.js'
import { renderChoices } from '../components/choices.js'
import { staffNav } from '../components/staffNav.js'
import { confirmAction, copyLink, openDialog } from '../shared/dialogs.js'
import { $, show, run } from '../shared/ui.js'

const titles = { company: 'Add company', admin: 'Add company admin', staff: 'Add staff', assign: 'Change queues' }
const slug = text => text.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9]+/g, '-').slice(0, 64).replace(/^-|-$/g, '')

export function mountProduct() {
  const editor = $('manageAccount')
  const invite = $('inviteDialog')
  let bootstrap = location.hash.slice(1)
  history.replaceState(null, '', '/admin')
  window.addEventListener('hashchange', () => location.reload())
  let identity, snapshot, company, timer

  function signIn(hint = 'First time here? Open the private setup link on the server computer.') {
    $('productLoading').hidden = true
    $('productAccess').hidden = false
    $('productConfirmField').hidden = !bootstrap
    $('productConfirm').required = Boolean(bootstrap)
    $('productPassword').autocomplete = bootstrap ? 'new-password' : 'current-password'
    $('productPassword').minLength = bootstrap ? 16 : 1
    show('productAccessTitle', bootstrap ? 'Create the product admin' : 'Product admin sign-in')
    show('productAccessHint', bootstrap ? 'Choose a lowercase username and a password of at least 16 characters.' : hint)
    show('productSubmit', bootstrap ? 'Create account' : 'Sign in')
    $('productUsername').focus()
  }

  function expired(error) {
    if (![401, 403].includes(error.status)) return false
    location.replace('/admin')
    return true
  }

  function renderAccounts() {
    const accounts = snapshot.accounts.filter(user => user.companyId === company.id)
    accountList(accounts, company.queues, accountAction)
  }

  function renderChoicesList() {
    const search = $('companySearch').value.trim().toLowerCase()
    const choices = snapshot.companies.map(({ id, label }) => ({ id, label, description: id === label ? '' : id, icon: 'dashboard' }))
    if (snapshot.accounts.some(account => !account.companyId)) {
      choices.push({ id: '_shared', label: 'Multiple companies', icon: 'person' })
    }
    const filtered = choices.filter(entry => (entry.label + ' ' + entry.id).toLowerCase().includes(search))
    $('companyNotFound').hidden = Boolean(filtered.length)
    $('companyDetail').hidden = !filtered.length
    const selected = company.id ?? '_shared'
    const match = filtered.some(item => item.id === selected) ? selected : filtered[0]?.id
    renderChoices('companyChoices', filtered, match, id => {
      $('userSearch').value = ''
      show('productNotice', '')
      render(id)
      $('selectedCompany').focus()
    })
    if (match && match !== selected) {
      $('userSearch').value = ''
      render(match)
      return false
    }
    return Boolean(match)
  }

  function render(id) {
    const shared = snapshot.accounts.some(user => !user.companyId)
    const sharedGroup = { id: null, label: 'Multiple companies', queues: snapshot.companies.flatMap(c => c.queues) }
    company = id === '_shared' && shared ? sharedGroup : snapshot.companies.find(c => c.id === id) ||
      snapshot.companies[0] || (shared && sharedGroup)
    $('productEmpty').hidden = Boolean(company)
    $('productLayout').hidden = !company
    if (!company) return
    show('productCount', snapshot.companies.length)
    if (!renderChoicesList()) return
    show('selectedCompany', company.label)
    const active = company.queues.filter(q => q.enabled)
    $('accountActions').hidden = $('companySummary').hidden = !company.id
    $('newStaff').disabled = !active.length
    show('queueSummary', active.length + (active.length === 1 ? ' active queue' : ' active queues'))
    show('productHint', !company.id ? 'These imported accounts have access to more than one company. Replace them with separate accounts before disabling them.'
      : !active.length ? 'A company admin needs to set up a queue before you can add staff.' : '')
    renderAccounts()
  }

  async function load(session) {
    if (session.role !== 'product') {
      $('returnToStaff').hidden = false
      signIn('This account has no product admin access. Signing in here will switch accounts in this browser.')
      return
    }
    const key = { username: session.username }
    snapshot = await api.platform(key)
    identity = key
    staffNav(session)
    $('staffNav').hidden = true
    $('profile').setAttribute('aria-label', 'Product admin account')
    show('accountTitle', 'Product admin account')
    show('accountLocation', 'Product administrator')
    $('productLoading').hidden = true
    $('productAccess').hidden = true
    $('productDesk').hidden = false
    render()
    clearTimeout(timer)
    timer = setTimeout(() => location.reload(), Math.max(0, session.expiresAt * 1000 - Date.now()))
  }

  $('productLogin').onsubmit = event => {
    event.preventDefault()
    run($('productSubmit'), async () => {
      const username = $('productUsername').value.trim()
      const password = $('productPassword').value
      if (bootstrap) {
        if (password !== $('productConfirm').value) {
          $('productConfirm').focus()
          throw Error('Passwords do not match. Enter your password again.')
        }
        await api.bootstrap(bootstrap, username, password)
        bootstrap = ''
        $('productConfirm').value = $('productPassword').value = ''
        signIn('Account created. Enter your password to sign in.')
        $('productPassword').focus()
        return
      }
      const session = await api.signIn(username, password)
      $('productPassword').value = ''
      await load(session)
    })
  }

  async function save(change) {
    show('productNotice', '')
    show('manageError', '')
    try {
      const { setupToken, ...updated } = await api.platform(identity, { ...change, revision: snapshot.revision })
      snapshot = updated
      $('userSearch').value = $('companySearch').value = ''
      render(change.companyId || company?.id || '_shared')
      if (setupToken) {
        show('inviteUser', change.username)
        show('copyInviteStatus', '')
        $('inviteLink').value = new URL('/setup#' + setupToken, location.origin).href
        openDialog(invite, 'selectedCompany')
      } else {
        editor.close()
        show('productNotice', change.username + (change.action === 'disable' ? ' disabled.' : ' now has updated queue access.'))
        $('selectedCompany').focus()
      }
    } catch (error) {
      if (expired(error)) return
      const reload = error.status === 409 || error.retryable
      $('reloadProduct').hidden = !reload
      show(editor.open ? 'manageError' : 'error', error.message)
    }
  }

  function edit(action, user) {
    const creating = action === 'company'
    const assigning = action === 'assign'
    const queues = assigning || action === 'staff'
    const username = $('newUsername')
    const id = $('newCompanyId')
    const form = $('accountForm')
    form.reset()
    show('manageTitle', titles[action])
    show('manageError', '')
    $('reloadProduct').hidden = true
    $('companyFields').hidden = id.disabled = $('newCompanyName').disabled = !creating
    $('chooseQueues').hidden = !queues
    $('usernameHelp').hidden = username.readOnly = assigning
    username.value = user?.username || ''
    let automatic = true
    id.oninput = () => { automatic = !id.value }
    $('newCompanyName').oninput = () => {
      if (automatic) id.value = slug($('newCompanyName').value)
    }
    show('accountHint', creating ? 'The first administrator will set up locations, queues and counters.'
      : assigning ? 'Saving signs this staff member out of all sessions.'
        : action === 'admin' ? 'This administrator can manage all locations and queues at ' + company.label + '.'
          : 'Choose the queues this staff member can serve at ' + company.label + '.')
    show('newUsernameLabel', creating ? 'First admin username' : 'Username')
    show('saveAccount', creating ? 'Create company' : assigning ? 'Save access' : 'Create account')
    if (queues) queueChoices(company.queues.filter(q => q.enabled), user?.queues || [])
    form.onsubmit = event => {
      event.preventDefault()
      const change = { action, username: username.value.trim() }
      if (!assigning) change.companyId = creating ? id.value : company.id
      if (creating) change.label = $('newCompanyName').value.trim()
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
    const first = creating ? $('newCompanyName') : assigning ? $('accountQueues').querySelector('input') : username
    first?.focus()
  }

  async function accountAction(action, user, button) {
    if (action === 'assign') return edit(action, user)
    const disable = action === 'disable'
    const accepted = await confirmAction({
      title: (disable ? 'Disable ' : 'Reissue link for ') + user.username + '?',
      description: disable ? 'This permanently blocks sign-in, ends all sessions and cancels any unused setup link.'
        : 'The previous setup link will stop working immediately.',
      label: disable ? 'Disable account' : 'Reissue link', danger: disable
    })
    if (accepted) await run(button, () => save({ action, username: user.username }))
  }

  $('companySearch').oninput = () => {
    show('productNotice', '')
    renderChoicesList()
  }
  $('userSearch').oninput = renderAccounts
  $('newCompany').onclick = () => edit('company')
  $('newAdmin').onclick = () => edit('admin')
  $('newStaff').onclick = () => edit('staff')
  $('reloadProduct').onclick = () => location.reload()
  $('refreshProduct').onclick = () => run($('refreshProduct'), async () => {
    try {
      snapshot = await api.platform(identity)
      show('productNotice', '')
      render(company?.id ?? '_shared')
    } catch (error) {
      if (!expired(error)) throw error
    }
  })
  invite.onclose = () => { $('inviteLink').value = '' }
  $('copyInvite').onclick = () => run($('copyInvite'), () =>
    copyLink($('inviteLink').value, () => show('copyInviteStatus', 'Link copied.')))
  $('out').onclick = () => run($('out'), async () => {
    $('accountDialog').close()
    try {
      await api.signOut(identity)
      location.replace('/admin')
    } catch (error) {
      if (!expired(error)) throw error
    }
  })
  document.addEventListener('visibilitychange', async () => {
    if (document.hidden || !identity) return
    try {
      const current = await api.platform(identity)
      if (current.revision >= snapshot.revision && !document.querySelector('dialog[open]')) {
        snapshot = current
        render(company?.id ?? '_shared')
      }
    } catch (error) {
      if (!expired(error)) show('error', 'Could not refresh accounts. Check your connection and refresh the list.')
    }
  })
  if (bootstrap) {
    signIn()
  } else {
    void run($('productSubmit'), async () => {
      try {
        await load(await api.profile())
      } catch (error) {
        signIn()
        if (error.status !== 401) throw error
      }
    })
  }
}
