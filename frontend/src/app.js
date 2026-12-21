import { mountDialogs } from './shared/dialogs.js'
import { icon } from './components/icons.js'
import { mountHome } from './pages/home.js'
import { mountTicket } from './pages/ticket.js'
import { mountDisplay } from './pages/display.js'
import { queueUrl } from './shared/queueContext.js'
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
for (const element of document.querySelectorAll('[data-icon]')) {
  element.prepend(icon(element.dataset.icon))
}
mountDialogs()

const brand = document.querySelector('.brand')
brand.href = $('visitorView').href = queueUrl('/')
$('switch').href = queueUrl('/staff')
$('publicDisplay').href = queueUrl('/display')
const selected = section === 'staff' ? 'switch' : section === 'display' ? 'publicDisplay' : 'visitorView'
$(selected).setAttribute('aria-current', 'page')
document.title = (section === 'private' ? 'Your ticket' : $(selected).textContent) + ' · Virtual Queue'
if (section !== 'private') {
  $(selected).onclick = event => {
    event.preventDefault()
    $(section === 'staff' ? 'staffTitle' : 'main').focus()
    window.scrollTo(0, 0)
  }
}
if (section === 'staff') {
  // Keep the authenticated desk in its tab without persisting credentials.
  for (const link of [brand, $('visitorView'), $('publicDisplay')]) {
    link.target = '_blank'
    link.rel = 'noopener'
  }
}
page.hidden = false
page.querySelector('[data-messages]').append($('messages'))
mount()
