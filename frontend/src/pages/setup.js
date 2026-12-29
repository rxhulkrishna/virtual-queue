import { api } from '../api/api.js'
import { $, show, run } from '../shared/ui.js'

export function mountSetup() {
  let token = location.hash.slice(1)
  history.replaceState(null, '', location.pathname)
  window.addEventListener('hashchange', () => location.reload())
  const form = $('setupForm')
  if (!/^[a-f0-9]{64}$/.test(token)) {
    form.hidden = true
    show('error', 'Open the full setup link you received or ask your operator for a new one.')
    return
  }

  form.onsubmit = event => {
    event.preventDefault()
    run($('finishSetup'), async () => {
      const password = $('setupPassword').value
      if (password !== $('setupConfirm').value) {
        $('setupConfirm').focus()
        throw Error('Passwords do not match. Enter your new password again.')
      }
      const account = await api.setup(token, password)
      token = ''
      form.reset()
      form.hidden = true
      show('setupTitle', 'Password saved')
      show('setupUsername', account.username)
      if (account.role === 'product') $('setupDone').querySelector('a').href = '/admin'
      $('setupDone').hidden = false
      $('setupDone').querySelector('a').focus()
    })
  }
}
