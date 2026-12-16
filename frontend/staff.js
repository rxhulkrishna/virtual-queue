import { api } from './api.js'
import { $, show, label, token, run, poll } from './ui.js'

let staffKey, head
function renderDesk(data) {
  $('login').hidden = true
  $('desk').hidden = false
  head = data.waiting[0]?.id
  show('called', label(data.current))
  show('total', data.waiting.length)
  show('call', head ? 'Call next · ' + label(head) : 'Call next')
  $('call').disabled = !head
  $('line').replaceChildren(...data.waiting.map(item => {
    const row = document.createElement('div')
    row.className = 'row'
    const number = document.createElement('b')
    number.textContent = label(item.id)
    row.append(number, item.source === 'visitor' ? 'Visitor' : 'Walk-in')
    return row
  }))
  if (!head) show('line', 'No one is waiting.')
}
async function refreshAfterSave() {
  try {
    renderDesk(await api.dashboard(staffKey))
    show('connection', '')
  } catch {
    head = undefined
    $('call').disabled = true
    show('connection', 'Saved. Refreshing the waiting list…')
  }
}
export function mountStaff() {
  $('help').hidden = true
  $('switch').href = '/'
  show('switch', 'Visitor view ↗')
  $('login').onsubmit = event => {
    event.preventDefault()
    run($('login').querySelector('button'), async () => {
      staffKey = $('key').value
      try { renderDesk(await api.dashboard(staffKey)) }
      catch (err) { staffKey = null; throw err }
      $('key').value = ''
      poll(() => api.dashboard(staffKey), renderDesk)
    })
  }
  $('out').onclick = () => location.reload()
  $('add').onclick = () => run($('add'), async () => {
    const key = sessionStorage.walkIn ||= token()
    const data = await api.walkIn(staffKey, key)
    sessionStorage.removeItem('walkIn')
    show('receipt', 'Walk-in added. Give the visitor ' + label(data.id) + '.')
    await refreshAfterSave()
  })
  $('call').onclick = async () => {
    await run($('call'), async () => {
      const data = await api.call(staffKey, head)
      show('receipt', 'Called ' + label(data.id) + '.')
      await refreshAfterSave()
    })
    $('call').disabled = !head
  }
}
