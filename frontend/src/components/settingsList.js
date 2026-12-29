import { $ } from '../shared/ui.js'
import { displayUrl, queueUrl } from '../shared/queueContext.js'
import { icon } from './icons.js'

function element(tag, className, text) {
  const node = document.createElement(tag)
  node.className = className
  if (text) node.textContent = text
  return node
}

function action(label, handler, symbol) {
  const button = element('button', 'textbtn', label)
  if (symbol) button.prepend(icon(symbol))
  button.onclick = handler
  return button
}

function link(label, url, symbol, newTab = false) {
  const anchor = element('a', 'textbtn', label)
  anchor.prepend(icon(symbol))
  anchor.href = url
  if (newTab) {
    anchor.target = '_blank'
    anchor.rel = 'noopener'
  }
  return anchor
}

function row(item, marker, description, edit) {
  const article = element('article', 'settingsRow')
  const text = element('div', 'grow')
  const heading = element('h4', '', item.label)
  text.append(heading, element('p', '', description))
  const button = action('Edit', edit)
  button.setAttribute('aria-label', 'Edit ' + item.label)
  article.append(marker, text, button)
  return article
}

export function renderSettingsList(queues, counters, { edit, toggle, share }) {
  const labels = new Map(counters.map(counter => [counter.id, counter.label]))
  $('queueRows').replaceChildren(...queues.map(queue => {
    const prefix = element('span', 'prefixSample', queue.ticketPrefix + '001')
    prefix.title = 'Example ticket number'
    const assigned = queue.counters.map(id => labels.get(id)).join(', ')
    const details = queue.enabled ? assigned : 'Archived'
    const article = row(queue, prefix, details, () => edit('queue', queue))
    const links = element('div', 'row wrap settingsLinks')
    if (queue.enabled) {
      links.append(link('Staff dashboard', queueUrl('/staff', queue.id), 'dashboard'))
      if (queue.joinCodeRequired) {
        links.append(element('span', 'muted', 'Create a temporary join QR on the dashboard.'))
      } else {
        links.append(action('Join QR', () => share(queue), 'qr'))
      }
      links.append(link('Public display', displayUrl(queue.id), 'public', true))
    }
    const archive = action(queue.enabled ? 'Archive' : 'Restore', event => toggle(queue, event.currentTarget))
    archive.classList.add('muted')
    links.append(archive)
    article.append(links)
    return article
  }))
  $('counterRows').replaceChildren(...counters.map(counter => {
    const assigned = queues.filter(queue => queue.enabled && queue.counters.includes(counter.id))
    const description = assigned.length === 0 ? 'Unassigned' :
      (assigned.length > 1 ? 'Shared by ' : 'Assigned to ') + assigned.map(item => item.label).join(', ')
    return row(counter, icon('counter', 22), description, () => edit('counter', counter))
  }))
}

export function renderAssignments(counters, assigned) {
  $('settingCounters').replaceChildren(...counters.map(counter => {
    const label = element('label', 'row')
    const input = document.createElement('input')
    input.type = 'checkbox'
    input.value = counter.id
    input.checked = assigned.includes(counter.id)
    label.append(input, element('span', '', counter.label))
    return label
  }))
}
