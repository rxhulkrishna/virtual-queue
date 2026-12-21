import { label } from '../shared/tickets.js'
import { $, show } from '../shared/ui.js'
import { renderChoices } from './choices.js'
import { icon } from './icons.js'

const PAGE_SIZE = 8
const sources = [
  { id: 'all', label: 'All tickets', icon: 'ticket' },
  { id: 'visitor', label: 'Online', icon: 'phone' },
  { id: 'walk-in', label: 'Walk-in', icon: 'person' }
]
const clock = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })

function ticketRow(ticket, next, manage) {
  const row = document.createElement('tr')
  const number = label(ticket.number ?? ticket.id)
  const id = document.createElement('span')
  id.className = 'row ticketId'
  id.append(icon('ticket', 19), number)
  if (next) {
    const badge = document.createElement('span')
    badge.className = 'next'
    badge.textContent = 'Next'
    id.append(badge)
  }
  row.insertCell().append(id)

  const source = document.createElement('span')
  source.className = 'row source'
  const online = ticket.source === 'visitor'
  source.append(icon(online ? 'phone' : 'person', 16), online ? 'Online' : 'Walk-in')
  row.insertCell().append(source)

  const joined = row.insertCell()
  joined.className = 'joined'
  const wait = row.insertCell()
  wait.className = 'wait'
  if (ticket.joinedAt == null) {
    joined.textContent = wait.textContent = '—'
    joined.title = wait.title = 'Join time unavailable'
  } else {
    joined.textContent = clock.format(ticket.joinedAt * 1000)
    wait.dataset.joined = ticket.joinedAt
  }

  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'icon flat'
  button.dataset.ticket = ticket.id
  button.setAttribute('aria-label', 'Manage ' + number)
  button.setAttribute('aria-haspopup', 'dialog')
  button.append(icon('more', 19))
  button.onclick = () => manage(ticket.id)
  row.insertCell().append(button)
  return row
}

function updateWaitTimes(list, now) {
  for (const cell of list.querySelectorAll('[data-joined]')) {
    const minutes = Math.max(0, Math.floor((now - Number(cell.dataset.joined)) / 60))
    const text = minutes + ' min'
    if (cell.textContent !== text) cell.textContent = text
  }
}

export function mountWaitingList(manage) {
  const list = $('line')
  const search = $('search')
  const filter = $('filterSource')
  let tickets = []
  let source = 'all'
  let serverTime
  let revealId
  let enabled = false
  let offset = 0
  let lastPage

  function render() {
    const query = search.value.trim().toUpperCase()
    const matches = tickets.filter(ticket =>
      (source === 'all' || ticket.source === source) && label(ticket.number ?? ticket.id).includes(query)
    )
    const count = matches.length
    const lastOffset = Math.max(0, Math.ceil(count / PAGE_SIZE) - 1) * PAGE_SIZE
    offset = Math.max(0, Math.min(offset, lastOffset))
    const end = Math.min(count, offset + PAGE_SIZE)
    const visible = matches.slice(offset, end)

    filter.classList.toggle('selected', source !== 'all')
    renderChoices('filterChoices', sources, source, id => {
      source = id
      firstPage()
    })
    $('prevPage').disabled = offset === 0
    $('nextPage').disabled = end >= count
    show('pageLabel', count ? (offset + 1) + '–' + end + ' of ' + count + (count === 1 ? ' ticket' : ' tickets') : '0 tickets')

    // Only the unfiltered queue head can be marked next.
    const page = JSON.stringify([tickets[0]?.id, visible])
    if (page !== lastPage) {
      const focused = list.contains(document.activeElement) && document.activeElement.dataset.ticket
      if (count) {
        list.replaceChildren(...visible.map(ticket => ticketRow(ticket, ticket === tickets[0], manage)))
      } else {
        const row = document.createElement('tr')
        const cell = row.insertCell()
        cell.colSpan = 5
        cell.className = 'queue-empty'
        cell.textContent = tickets.length ? 'No matching tickets. Try another search or source.' : 'No one is waiting.'
        if (tickets.length) {
          const clear = document.createElement('button')
          clear.className = 'btn'
          clear.textContent = 'Clear search and filter'
          clear.onclick = () => {
            source = 'all'
            search.value = ''
            firstPage()
            search.focus()
          }
          cell.append(clear)
        }
        list.replaceChildren(row)
      }
      if (focused) (list.querySelector('[data-ticket="' + focused + '"]') || search).focus({ preventScroll: true })
      lastPage = page
    }
    for (const button of list.querySelectorAll('button')) button.disabled = !enabled
    updateWaitTimes(list, serverTime)
  }

  function revealTicket() {
    if (revealId == null) return
    const index = tickets.findIndex(ticket => ticket.id === revealId)
    if (index < 0) return
    revealId = undefined
    search.value = ''
    source = 'all'
    offset = Math.floor(index / PAGE_SIZE) * PAGE_SIZE
    render()
  }

  function firstPage() {
    offset = 0
    render()
  }

  search.oninput = firstPage
  $('prevPage').onclick = () => {
    offset -= PAGE_SIZE
    render()
  }
  $('nextPage').onclick = () => {
    offset += PAGE_SIZE
    render()
  }

  return {
    tick(now) {
      serverTime = now
      updateWaitTimes(list, now)
    },
    reveal(id) {
      revealId = id
      revealTicket()
    },
    update(waiting, now) {
      serverTime = now ?? Math.floor(Date.now() / 1000)
      enabled = true
      tickets = waiting
      revealTicket()
      render()
    },
    disable() {
      enabled = false
      render()
    },
    reset() {
      search.value = ''
      source = 'all'
      revealId = undefined
      tickets = []
      firstPage()
    },
    destroy() {
      search.oninput = null
      $('filterChoices').replaceChildren()
      $('prevPage').onclick = null
      $('nextPage').onclick = null
    }
  }
}
