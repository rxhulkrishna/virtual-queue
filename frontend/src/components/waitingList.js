import { label } from '../shared/tickets.js'

const renderedQueues = new WeakMap()

function text(content, className) {
  const element = document.createElement('span')
  element.className = className
  element.textContent = content
  return element
}

function ticketRow(ticket, index) {
  const row = document.createElement('li')
  row.className = index === 0 ? 'row queue-next' : 'row'
  row.append(
    text(label(ticket.number ?? ticket.id), 'queue-number'),
    text(ticket.source === 'visitor' ? 'Visitor' : 'Walk-in', 'queue-source')
  )
  if (index === 0) row.append(text('Next', 'queue-position'))
  return row
}

export function renderWaitingList(list, tickets) {
  const queue = JSON.stringify(tickets.map(({ id, number, source }) => [id, number, source]))
  if (renderedQueues.get(list) === queue) return

  if (tickets.length > 0) {
    list.replaceChildren(...tickets.map(ticketRow))
  } else {
    const empty = document.createElement('li')
    empty.className = 'queue-empty'
    empty.textContent = 'No one is waiting.'
    list.replaceChildren(empty)
  }

  renderedQueues.set(list, queue)
}
