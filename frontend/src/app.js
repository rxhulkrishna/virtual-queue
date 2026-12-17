import { mountHome } from './pages/home.js'
import { mountTicket } from './pages/ticket.js'
import { mountDisplay } from './pages/display.js'
import { updateNavigation } from './shared/queueContext.js'
import { mountStaff } from './pages/staff.js'
import { $ } from './shared/ui.js'

const pages = {
  '/': ['home', mountHome],
  '/ticket': ['private', mountTicket],
  '/staff': ['staff', mountStaff],
  '/display': ['display', mountDisplay]
}

document.querySelector('.skip-link').addEventListener('click', event => {
  event.preventDefault()
  $('main').focus()
  $('main').scrollIntoView({block:'start'})
})

const [section, mount] = pages[location.pathname]
const page = $(section)
updateNavigation()
if (section === 'home' || section === 'display') {
  window.addEventListener('hashchange', () => updateNavigation())
}
page.hidden = false
page.querySelector('[data-messages]').append($('messages'))
mount()
