import { mountIdentity } from './pages/identity.js'
import { mountHelp } from './pages/help.js'
import { mountProduct } from './pages/product.js'
import { mountDialogs } from './shared/dialogs.js'
import { icon } from './components/icons.js'
import { mountHome } from './pages/home.js'
import { mountTicket } from './pages/ticket.js'
import { mountDisplay } from './pages/display.js'
import { queueUrl } from './shared/queueContext.js'
import { mountSettings } from './pages/settings.js'
import { mountSetup } from './pages/setup.js'
import { mountStaff } from './pages/staff.js'
import { $ } from './shared/ui.js'

const pages = {
  '/': ['home', mountHome],
  '/ticket': ['private', mountTicket],
  '/help': ['manual', mountHelp],
  '/staff': ['staff', mountStaff],
  '/admin': ['product', mountProduct],
  '/setup': ['setup', mountSetup],
  '/settings': ['settings', mountSettings],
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
if (['staff', 'product', 'settings', 'setup'].includes(section)) mountIdentity()

const brand = document.querySelector('.brand')
const titles = {
  manual: 'Help center', product: 'Product administration', staff: 'Staff dashboard', settings: 'Company settings', setup: 'Account setup',
  private: 'Your ticket', display: 'Public display', home: 'Join the queue'
}
document.title = titles[section] + ' · Virtual Queue'
if (section === 'manual' || section === 'staff' || section === 'settings' || section === 'product') {
  brand.href = section === 'product' ? '/admin' : queueUrl('/staff')
  for (const link of [$('visitorView'), $('publicDisplay')]) {
    link.target = '_blank'
    link.rel = 'noopener'
  }
  window.addEventListener('pageshow', event => {
    if (event.persisted) location.reload()
  })
} else {
  $('staffNav').remove()
  if (section === 'display' || section === 'setup') brand.removeAttribute('href')
  else brand.href = queueUrl('/')
}
document.querySelector('[data-open="helpDialog"]').hidden = ['setup', 'settings', 'display', 'product', 'manual'].includes(section)
page.hidden = false
page.querySelector('[data-messages]').append($('messages'))
mount()
