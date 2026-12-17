import { api } from '../api/api.js'
import { $, show, poll } from '../shared/ui.js'
import { label } from '../shared/tickets.js'
import { joinUrl, readJoinCode, selectedQueue } from '../shared/queueContext.js'
import { renderQr } from '../components/qr.js'

export function mountDisplay() {
  const queue = selectedQueue()
  let renderedCalls
  let renderedJoin
  let lastData

  function showEntryStatus(message) {
    $('displayQr').hidden = true
    $('displayQr').replaceChildren()
    $('displayQrStatus').hidden = false
    show('displayQrStatus', message)
  }

  poll(() => api.display(queue), data => {
    lastData = data
    show('displayTitle', data.label)
    show('displayLocation', data.location === data.label ? '' : data.location)
    const intake = data.intake
    const ended = intake?.state === 'ended'
    const draining = intake?.state === 'draining'
    const blocked = ended || draining || data.paused || intake?.full
    let message = ''
    if (ended) message = intake.message || 'Service has ended.'
    else if (data.paused) message = 'Queue paused. ' + (data.message || 'Please check with staff.')
    else if (draining) message = intake.message || 'Entry is closed. Tickets already in line will be served.'
    else if (intake?.full) message = 'The queue is full. Entry will reopen when a spot becomes available.'
    show('displayNotice', message)
    show('displayWaiting', ended ? '' : data.count + (data.count === 1 ? ' person waiting' : ' people waiting'))
    const empty = ended ? 'No visits in progress.' : 'No tickets called yet.'
    const calls = JSON.stringify([data.calls, empty])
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
        row.className = 'board-empty'
        row.textContent = empty
        rows.push(row)
      }
      $('displayCalls').replaceChildren(...rows)
    }

    const { code, expiresAt } = readJoinCode()
    const validCode = /^[a-f0-9]{32}$/.test(code) && (!expiresAt || Date.now() < expiresAt * 1000)
    const joining = !blocked && (!data.joinCodeRequired || validCode)
    const url = joining ? joinUrl(queue, validCode ? code : '') : null
    const joinTarget = url?.href || ''
    const status = blocked ? 'Entry is currently unavailable.' : 'Ask staff for the current join QR.'
    const renderKey = joinTarget || status
    $('displayAssist').hidden = Boolean(blocked)
    if (renderKey === renderedJoin) return
    renderedJoin = renderKey
    $('displayJoinLink').hidden = !url
    $('displayJoinHint').hidden = !url
    if (url) {
      $('displayJoinLink').href = url
      showEntryStatus('Preparing the join QR…')
      const qr = document.createElement('div')
      renderQr(qr, url.href, { label: 'Scan to open the join page' }).then(() => {
        if (renderedJoin !== renderKey) return
        $('displayQr').replaceChildren(...qr.childNodes)
        $('displayQr').hidden = false
        $('displayQrStatus').hidden = true
      }).catch(() => {
        if (renderedJoin !== renderKey) return
        $('displayJoinHint').hidden = true
        showEntryStatus('QR unavailable. Use the join link below or ask staff.')
      })
    } else {
      showEntryStatus(status)
    }
  }, (error, stop) => {
    $('displayJoinLink').hidden = true
    $('displayJoinHint').hidden = true
    $('displayAssist').hidden = true
    renderedJoin = undefined
    showEntryStatus('Ask staff about joining.')
    if ([400, 404].includes(error.status)) {
      stop()
      show('displayNotice', 'This queue could not be found.')
    } else {
      show('displayNotice', lastData ? 'Live updates interrupted. Check with staff for the latest calls.' : 'Connecting to the queue…')
    }
    return true
  })
}
