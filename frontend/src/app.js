import { mountHome } from './pages/home.js'
import { mountTicket } from './pages/ticket.js'
import { mountStaff } from './pages/staff.js'
import { $ } from './shared/ui.js'

const pages = {
  '/': ['home', mountHome],
  '/ticket': ['private', mountTicket],
  '/staff': ['staff', mountStaff]
}

document.querySelector('.skip-link').addEventListener('click', event => {
  event.preventDefault()
  $('main').focus()
  $('main').scrollIntoView({block:'start'})
})

const [section, mount] = pages[location.pathname]
const page = $(section)
page.hidden = false
page.querySelector('[data-messages]').append($('messages'))
mount()
