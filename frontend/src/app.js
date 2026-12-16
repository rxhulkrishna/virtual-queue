import { mountHome } from './pages/home.js'
import { mountTicket } from './pages/ticket.js'
import { mountStaff } from './pages/staff.js'
import { $ } from './shared/ui.js'

const pages = {
  '/': ['home', mountHome],
  '/ticket': ['private', mountTicket],
  '/staff': ['staff', mountStaff]
}

const [section, mount] = pages[location.pathname]
$(section).hidden = false
mount()
