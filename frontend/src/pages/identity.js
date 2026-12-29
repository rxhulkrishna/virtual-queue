import { post } from '../api/api.js'
import { icon } from '../components/icons.js'
import { confirmAction, openDialog } from '../shared/dialogs.js'
import { $, show, run } from '../shared/ui.js'
export { mountTeam } from './people.js'

function togglePassword(input) {
  const wrapper = document.createElement('div')
  wrapper.className = 'passwordField'
  const toggle = document.createElement('button')
  toggle.type = 'button'
  toggle.className = 'passwordToggle'
  toggle.setAttribute('aria-controls', input.id)
  function setVisible(reveal) {
    input.type = reveal ? 'text' : 'password'
    const label = reveal ? 'Hide password' : 'Show password'
    toggle.replaceChildren(icon(reveal ? 'eyeOff' : 'eye', 20))
    toggle.setAttribute('aria-label', label)
    toggle.title = label
  }
  const mask = () => setVisible(false)
  mask()
  toggle.onclick = () => setVisible(input.type === 'password')
  input.before(wrapper)
  wrapper.append(input, toggle)
  input.form?.addEventListener('reset', mask)
  input.form?.addEventListener('submit', mask)
}

export function mountIdentity() {
  if (!['/admin', '/settings', '/staff', '/setup'].includes(location.pathname)) return
  const recovery = $('recoveryDialog')
  const profile = $('profileDialog')
  document.body.append(recovery, profile)
  for (const id of ['oldPassword', 'changedPassword', 'changedConfirm', 'profilePassword', 'productPassword', 'productConfirm',
    'setupPassword', 'setupConfirm', 'key']) togglePassword($(id))

  const product = location.pathname === '/admin'
  function forgot() {
    show('recoveryNotice', '')
    $('recoveryForm').reset()
    $('recoveryForm').hidden = false
    openDialog(recovery)
    $('recoveryEmail').focus()
  }
  $('forgotProduct').onclick = $('forgotStaff').onclick = forgot
  $('recoveryForm').onsubmit = event => {
    event.preventDefault()
    void run($('sendRecovery'), async () => {
      try {
        const { mailEnabled } = await post('forgot', { email: $('recoveryEmail').value.trim() })
        $('recoveryForm').hidden = true
        show('recoveryNotice', mailEnabled ? 'If the account is active, check its registered inbox and spam folder. The reset link expires in 30 minutes.'
          : product ? 'Email recovery is unavailable. Contact the person responsible for this installation.'
            : 'Email recovery is unavailable. Ask your company admin for a reset link. Company admins can request one from the product admin.')
      } catch (error) {
        show('recoveryNotice', error.message)
      }
    })
  }

  let key
  const account = body => post('staff/account', body, key)
  function notice(message, failed = false) {
    $('personalNotice').classList.toggle('danger', failed)
    show('personalNotice', message)
  }
  function panel(active) {
    notice('')
    for (const [button, section] of [['showPersonal','personalForm'], ['showPassword','passwordForm'], ['showSessions','sessionPanel']]) {
      $(section).hidden = active !== section
      $(button).setAttribute('aria-pressed', String(active === section))
      $(button).onclick = () => panel(section)
    }
    $('passwordForm').reset()
    $('profilePassword').value = ''
  }
  function render(data) {
    $('personalName').value = data.fullName || ''
    $('personalEmail').value = data.email || ''
    show('personalUsername', data.username + (data.employeeId ? ' · ' + data.employeeId : ''))
    show('personalDelivery', data.mailEnabled ? 'Use an email you can access to recover your password.'
      : 'Email recovery is unavailable on this installation.')
    $('sessionRows').replaceChildren(...data.sessions.map(session => {
      const row = document.createElement('p')
      row.textContent = (session.current ? 'This session' : 'Other session') + ' · Expires ' + new Date(session.expiresAt * 1000).toLocaleString()
      return row
    }))
    $('personalBody').hidden = false
  }
  function fail(error) {
    if (error.status === 401 && error.code === 'SESSION_EXPIRED') return location.reload()
    notice(error.message, true)
  }
  $('manageProfile').onclick = () => {
    key = { username: $('accountName').textContent }
    panel('personalForm')
    $('personalBody').hidden = true
    notice('Loading account…')
    openDialog(profile)
    void run($('manageProfile'), async () => {
      try {
        const data = await account({})
        if (!profile.open) return
        render(data)
        notice('')
        $('personalName').focus()
      } catch (error) { fail(error) }
    })
  }
  profile.onclose = () => {
    $('personalForm').reset()
    $('passwordForm').reset()
    $('sessionRows').replaceChildren()
    key = null
  }
  for (const [id, action, button] of [['personalForm', 'profile', 'savePersonal'], ['passwordForm', 'password', 'savePassword']]) {
    $(id).onsubmit = event => {
      event.preventDefault()
      void run($(button), async () => {
        const changing = action === 'password'
        const currentPassword = $(changing ? 'oldPassword' : 'profilePassword').value
        if (changing && $('changedPassword').value !== $('changedConfirm').value) {
          $('changedConfirm').focus()
          return notice('The new passwords don’t match.', true)
        }
        const details = changing ? { password: $('changedPassword').value } :
          { fullName: $('personalName').value.trim(), email: $('personalEmail').value.trim() }
        try {
          const result = await account({ action, currentPassword, ...details })
          if (result.signedOut) return signInAgain()
          if (!profile.open) return
          render(result)
          $('profilePassword').value = ''
          notice('Your profile has been updated.')
        } catch (error) { fail(error) }
      })
    }
  }
  function signInAgain() {
    location.replace(product ? '/admin' : '/staff?signin=1')
  }
  $('endSessions').onclick = async () => {
    const identity = key
    if (!await confirmAction({ title: 'Sign out everywhere?', label: 'Sign out everywhere',
      description: 'This ends all your sessions, including the one on this device.' })) return
    await run($('manageProfile'), async () => {
      await post('staff/account', { action: 'logoutAll' }, identity)
      signInAgain()
    })
  }
}
