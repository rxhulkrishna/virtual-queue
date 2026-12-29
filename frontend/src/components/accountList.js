import { $, show } from '../shared/ui.js'
import { icon } from './icons.js'

function element(tag, className, text) {
  const node = document.createElement(tag)
  node.className = className
  if (text) node.textContent = text
  return node
}

export function queueChoices(queues, assigned) {
  $('accountQueues').replaceChildren(...queues.map(queue => {
    const label = element('label', 'row')
    const box = document.createElement('input')
    box.type = 'checkbox'
    box.value = queue.id
    box.checked = assigned.includes(queue.id)
    label.append(box, element('span', '', queue.location + ' · ' + queue.label))
    return label
  }))
}

export const statuses = { pending: 'Pending setup', expired: 'Link expired', active: 'Active', disabled: 'Disabled', archived: 'Archived' }

export function paginate(id, rows, page, size, select) {
  const pager = $(id)
  const count = Math.ceil(rows.length / size)
  const current = Math.max(0, Math.min(page, count - 1))
  const start = current * size
  pager.hidden = count <= 1
  if (count > 1) {
    function button(next) {
      const control = element('button', 'icon')
      control.append(icon(next ? 'right' : 'left'))
      control.setAttribute('aria-label', next ? 'Next page' : 'Previous page')
      control.disabled = next ? current === count - 1 : current === 0
      control.onclick = () => {
        select(current + (next ? 1 : -1))
        const buttons = pager.querySelectorAll('button')
        const target = buttons[next ? 1 : 0]
        if (target && !target.disabled) target.focus()
        else pager.querySelector('button:enabled')?.focus()
      }
      return control
    }
    pager.replaceChildren(button(false), element('span', '', (start + 1) + '–' + Math.min(start + size, rows.length) + ' of ' + rows.length), button(true))
  }
  return rows.slice(start, start + size)
}

export function accountList(accounts, queues, onAction, page, choose) {
  const search = $('userSearch').value.trim().toLowerCase()
  const status = $('userStatus').value
  const rows = accounts.filter(a => (!status || a.status === status) &&
    [a.username, a.fullName, a.email, a.employeeId].some(value => value?.toLowerCase().includes(search)))
  const labels = new Map(queues.map(q => [q.id, q.location + ' · ' + q.label + (q.enabled ? '' : ' (archived)')]))
  const limit = innerWidth <= 900 ? 5 : Math.max(2, Math.floor((innerHeight - 425) / 75))
  const visible = paginate('accountPager', rows, page, limit, choose)
  $('productAccounts').replaceChildren(...visible.map(account => {
    const { username, role, status: state, fullName, email } = account
    const row = element('article', 'accountRow')
    row.dataset.user = username
    const identity = element('div', 'row')
    const initials = (fullName || username).split(/[\s._-]+/).slice(0, 2).map(word => word[0]).join('').toUpperCase()
    const avatar = element('span', 'avatar', initials)
    avatar.setAttribute('aria-hidden', 'true')
    const name = element('div', 'grow')
    const title = element('h4', '', fullName || username)
    title.title = title.textContent
    const detail = element('p', '', fullName ? username : email || (role === 'admin' ? 'Company admin' : 'Staff'))
    detail.title = detail.textContent
    name.append(title, detail)
    identity.append(avatar, name)
    const badge = element('span', 'badge ' + state, statuses[state])
    const scope = role === 'admin' ? 'All company queues' : account.queues.map(id => labels.get(id) || id).join(', ')
    const summary = element('p', 'accountScope', scope || 'No active queues')
    summary.title = summary.textContent
    const more = element('button', 'icon flat')
    more.append(icon('more'))
    more.setAttribute('aria-label', 'Manage ' + username)
    more.setAttribute('aria-haspopup', 'dialog')
    more.onclick = () => onAction(account, scope)
    row.append(identity, summary, badge, more)
    return row
  }))
  show('accountsEmpty', rows.length ? '' : search || status ? 'No matching accounts.' : 'No accounts yet.')
}

export function companyRows(companies, accounts, open) {
  const totals = new Map()
  for (const account of accounts) {
    if (account.status !== 'archived') totals.set(account.companyId, (totals.get(account.companyId) || 0) + 1)
  }
  $('companyChoices').replaceChildren(...companies.map(company => {
    const row = element('button', 'directoryGrid companyRow')
    row.dataset.choice = company.id
    const identity = element('span', 'row')
    const mark = element('span', 'companyMark')
    mark.append(icon('building', 21))
    const name = element('span', 'grow')
    name.append(element('strong', '', company.label))
    if (company.label !== company.id) name.append(element('small', '', company.id))
    identity.append(mark, name)
    const queues = company.queues.filter(item => item.enabled).length
    const admins = totals.get(company.id) || 0
    const state = company.suspended ? 'Suspended' : 'Active'
    const badge = element('span', 'badge', state)
    if (company.suspended) badge.dataset.state = 'paused'
    row.title = company.label
    row.setAttribute('aria-label', [company.label, company.id !== company.label && company.id,
      queues + (queues === 1 ? ' active queue' : ' active queues'), admins + (admins === 1 ? ' admin' : ' admins'), state]
      .filter(Boolean).join(', '))
    row.append(identity, element('span', 'directoryNumber', String(queues)),
      element('span', 'directoryNumber', String(admins)), badge, icon('right'))
    row.onclick = () => open(company.id)
    return row
  }))
}
