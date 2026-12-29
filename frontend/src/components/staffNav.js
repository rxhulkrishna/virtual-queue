import { $, show } from '../shared/ui.js'

export function staffNav(session, settings = false) {
  const name = session?.username || (session ? 'Local staff' : '')
  const initials = name.split(/[\s._-]+/).filter(Boolean).slice(0, 2).map(part => part[0]).join('').toUpperCase()
  show('accountName', name)
  $('manageProfile').hidden = !session?.username
  show('accountInitials', initials)
  show('profileInitials', initials)
  show('accountLocation', '')
  $('profile').hidden = $('staffNav').hidden = !session
  $('switch').hidden = !settings
  $('settingsLink').hidden = session?.role !== 'admin'
  $('visitorView').hidden = $('publicDisplay').hidden = settings
  if (settings) $('settingsLink').setAttribute('aria-current', 'page')
}
