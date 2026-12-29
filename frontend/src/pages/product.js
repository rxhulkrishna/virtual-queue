import { api } from '../api/api.js'
import { mountPeople } from './people.js'
import { mountConsole } from './console.js'
import { staffNav } from '../components/staffNav.js'
import { $, show, run } from '../shared/ui.js'

export function mountProduct() {
  let bootstrap = location.hash.slice(1)
  history.replaceState(null, '', '/admin' + location.search)
  window.addEventListener('hashchange', () => location.reload())
  let identity, timer

  function signIn(hint = 'First time here? Open the private setup link on the server computer.') {
    $('productLoading').hidden = true
    $('productAccess').hidden = false
    $('forgotProduct').hidden = Boolean(bootstrap)
    $('productEmailField').hidden = $('productEmail').disabled = !bootstrap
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

  async function load(session) {
    if (session.role !== 'product') {
      $('returnToStaff').hidden = false
      signIn('This account has no product admin access. Signing in here will switch accounts in this browser.')
      return
    }
    const key = { username: session.username }
    const snapshot = await api.platform(key)
    identity = key
    staffNav(session)
    $('staffNav').hidden = true
    $('profile').setAttribute('aria-label', 'Product admin account')
    show('accountTitle', 'Product admin account')
    show('accountLocation', 'Product administrator')
    $('productLoading').hidden = true
    $('productAccess').hidden = true
    $('productDesk').hidden = false
    const { onSection } = mountPeople(session, snapshot)
    mountConsole({ session, content: $('productDesk'), onSection, empty: !snapshot.companies.length })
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
        await api.bootstrap(bootstrap, username, password, $('productEmail').value.trim())
        bootstrap = ''
        $('productEmail').value = $('productConfirm').value = $('productPassword').value = ''
        signIn('Account created. Enter your password to sign in.')
        $('productPassword').focus()
        return
      }
      const session = await api.signIn(username, password)
      $('productPassword').value = ''
      await load(session)
    })
  }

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
    try { await api.profile(identity) } catch (error) { expired(error) }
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
