import { api } from '../api/api.js'
import { $, show, poll } from '../shared/ui.js'
import { label } from '../shared/tickets.js'
import { joinUrl, queueTitle, readJoinCode, selectedQueue } from '../shared/queueContext.js'
import { renderQr } from '../components/qr.js'

export function mountDisplay() {
  const queue = selectedQueue()
  let renderedCalls
  let renderedJoin
  poll(() => api.display(queue), data => {
    show('displayLocation', queueTitle(data.label, data.location))
    const message = data.paused ? 'Queue paused. ' + (data.message || 'Please check with staff.') : ''
    show('displayNotice', message)
    show('displayWaiting', data.count + (data.count === 1 ? ' person waiting' : ' people waiting'))
    const calls = JSON.stringify(data.calls)
    if (calls !== renderedCalls) {
      renderedCalls = calls
      const rows = data.calls.map(call => {
        const row = document.createElement('li')
        const number = document.createElement('strong')
        const destination = document.createElement('span')
        number.className = 'queue-number'
        number.textContent = label(call.id)
        destination.textContent = call.label
        row.append(number, destination)
        return row
      })
      if (!rows.length) {
        const row = document.createElement('li')
        row.textContent = 'No tickets called yet.'
        rows.push(row)
      }
      $('displayCalls').replaceChildren(...rows)
    }

    const { code, expiresAt } = readJoinCode()
    const validCode = code && (!expiresAt || Date.now() < expiresAt * 1000)
    const joining = !data.paused && (!data.joinCodeRequired || validCode)
    const url = joining ? joinUrl(queue, validCode ? code : '') : null
    const joinTarget = url?.href || ''
    if (joinTarget === renderedJoin) return
    renderedJoin = joinTarget
    $('displayQr').hidden = !url
    $('displayJoinLink').hidden = !url
    if (url) {
      $('displayJoinLink').href = url
      show('displayJoinHint', 'Scan with your phone camera. You’ll confirm before joining.')
      renderQr($('displayQr'), url.href, { label: 'Scan to open the join page' }).catch(() => {
        if (renderedJoin !== url.href) return
        show('displayJoinHint', 'The QR is unavailable. Use the join link below or ask staff.')
      })
    } else {
      $('displayQr').replaceChildren()
      show('displayJoinHint', data.paused ? 'Joining is paused. Ask staff when the queue will reopen.' : 'Ask staff for the current join QR.')
    }
  }, error => {
    $('displayQr').hidden = true
    $('displayJoinLink').hidden = true
    renderedJoin = undefined
    if (error.status === 404) show('displayJoinHint', 'This queue could not be found.')
  })
}
