import { $, show } from '../shared/ui.js'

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

const status = { pending: 'Pending setup', expired: 'Link expired', active: 'Active', disabled: 'Disabled' }

export function accountList(accounts, queues, onAction) {
  const search = $('userSearch').value.trim().toLowerCase()
  const rows = accounts.filter(account => account.username.includes(search))
  const labels = new Map(queues.map(queue => [queue.id,
    queue.location + ' · ' + queue.label + (queue.enabled ? '' : ' (archived)')]))
  $('productAccounts').replaceChildren(...rows.map(account => {
    const { username, role, status: state } = account
    const row = element('article', 'accountRow')
    row.dataset.user = username
    const identity = element('div', 'row')
    const initials = username.split(/[._-]+/).slice(0, 2).map(word => word[0]).join('').toUpperCase()
    const avatar = element('span', 'avatar', initials)
    avatar.setAttribute('aria-hidden', 'true')
    const name = element('div', 'grow')
    name.append(element('h4', '', username), element('p', '', role === 'admin' ? 'Company admin' : 'Staff'))
    identity.append(avatar, name)
    const badge = element('span', 'badge ' + state, status[state])
    const scope = role === 'admin' ? 'All company queues' : account.queues.map(id => labels.get(id) || id).join(', ')
    const actions = element('div', 'row wrap accountButtons')
    function add(action, text) {
      const button = element('button', 'textbtn', text)
      if (action === 'disable') button.classList.add('danger')
      button.onclick = () => onAction(action, account, button)
      actions.append(button)
    }
    if (state !== 'disabled') {
      if (state === 'pending' || state === 'expired') add('reissue', 'Reissue link')
      if (role === 'staff' && account.companyId && queues.some(q => q.enabled)) add('assign', 'Change queues')
      add('disable', 'Disable')
    }
    row.append(identity, badge, element('p', 'accountScope', scope || 'No active queues'), actions)
    return row
  }))
  show('accountsEmpty', rows.length ? '' : search ? 'No matching usernames.' : 'No accounts yet.')
}
