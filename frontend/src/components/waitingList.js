import { label } from '../shared/tickets.js'

function ticketRow(item) {
  const row = document.createElement('li')
  row.className = 'row'
  const number = document.createElement('b')
  number.textContent = label(item.id)
  row.append(number, item.source === 'visitor' ? 'Visitor' : 'Walk-in')
  return row
}

export function renderWaitingList(list, tickets) {
  list.replaceChildren(...tickets.map(ticketRow))
  if (tickets.length === 0) {
    const empty = document.createElement('li')
    empty.textContent = 'No one is waiting.'
    list.append(empty)
  }
}
