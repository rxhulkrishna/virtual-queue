import { $ } from './ui.js'
import { mountHome, mountTicket } from './visitor.js'
import { mountStaff } from './staff.js'

const pages = {
  '/': ['home', mountHome],
  '/ticket': ['private', mountTicket],
  '/staff': ['staff', mountStaff]
}
const [section, mount] = pages[location.pathname]
$(section).hidden = false
mount()
