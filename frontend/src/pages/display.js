import { mountAnnouncements } from '../components/announcements.js'
import { icon } from '../components/icons.js'
import { api } from '../api/api.js'
import { $, show, liveView } from '../shared/ui.js'
import { label } from '../shared/tickets.js'
import { entryRestriction, joinUrl, queueTitle, readJoinCode, selectedQueue } from '../shared/queueContext.js'
import { renderQr } from '../components/qr.js'

export function mountDisplay() {
  const queue = selectedQueue()
  const voice = mountAnnouncements({ display: true, report: message => show('error', message) })
  voice.selectQueue(queue)
  const { code } = readJoinCode()
  window.addEventListener('hashchange', () => location.reload())
  const button = $('fullscreen')
  function setFullscreen(full) {
    document.body.classList.toggle('full', full)
    button.replaceChildren(icon(full ? 'shrink' : 'full'), full ? 'Exit fullscreen' : 'Fullscreen')
  }
  button.onclick = async () => {
    const full = !document.body.classList.contains('full')
    setFullscreen(full)
    try {
      if (full) await document.documentElement.requestFullscreen()
      else if (document.fullscreenElement) await document.exitFullscreen()
    } catch {
      // Retain the uncluttered display on browsers without native fullscreen.
    }
  }
  document.addEventListener('fullscreenchange', () => setFullscreen(Boolean(document.fullscreenElement)))
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !document.fullscreenElement) setFullscreen(false)
  })
  let renderedCalls
  let renderedJoin
  liveView({ view: 'display', queue }, () => api.display(queue, code), data => {
    voice.updateDisplay(data)
    const restriction = entryRestriction(data)
    const state = restriction?.label || 'Live'
    show('displayState', state)
    $('displayState').dataset.state = state.toLowerCase()
    show('displayLocation', queueTitle(data.label, data.location))
    const ended = data.intake?.state === 'ended'
    show('displayTitle', ended ? 'Service has ended' : 'Now serving')
    $('displayCalls').hidden = false
    const breakNotice = data.availability?.available === 0 ? 'Counters are on a break. You can still join the queue.' : ''
    show('displayNotice', ended ? '' : restriction?.notice || breakNotice)
    show('displayWaiting', ended ? '' : data.count + (data.count === 1 ? ' person waiting' : ' people waiting'))
    const calls = JSON.stringify([ended, ended && data.intake.message, data.ticketPrefix, data.calls])
    if (calls !== renderedCalls) {
      renderedCalls = calls
      const rows = data.calls.map(call => {
        const row = document.createElement('li')
        const number = document.createElement('strong')
        const destination = document.createElement('span')
        row.className = 'pass'
        const face = document.createElement('div')
        face.className = 'passTop'
        number.className = 'num'
        number.textContent = label(call.id, data.ticketPrefix)
        destination.textContent = call.label
        face.append(destination, number)
        row.append(face)
        return row
      })
      if (!rows.length) {
        const row = document.createElement('li')
        row.className = 'panel empty'
        row.textContent = ended ? data.intake.message || 'Ask staff when service will reopen.' : 'No tickets called yet.'
        rows.push(row)
      }
      $('displayCalls').replaceChildren(...rows)
    }

    const validCode = code && data.joinCodeValid
    const joining = !restriction && (!data.joinCodeRequired || validCode)
    const url = joining ? joinUrl(queue, validCode ? code : '') : null
    const joinTarget = url?.href || ''
    $('visitorView').href = url || joinUrl(queue)
    $('displayAssist').hidden = Boolean(restriction)
    show('displayJoinTitle', ended ? 'Previous tickets' : restriction ? 'New tickets unavailable' : url ? 'Scan to join' : 'Join the queue')
    if (!url) {
      let hint = 'Ask staff for the current join QR.'
      if (ended) hint = 'Use your private ticket link to check the outcome of your visit.'
      else if (restriction) hint = 'If you have a ticket, follow it on your phone or ask staff for help.'
      show('displayJoinHint', hint)
    }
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
      $('displayJoinLink').removeAttribute('href')
    }
  }, error => {
    const missing = error.status === 404 || error.status === 400
    show('displayState', error.code === 'offline' ? 'Offline' : 'Unavailable')
    $('displayState').dataset.state = 'offline'
    show('displayTitle', missing ? 'Queue not found' : 'Live display unavailable')
    show('displayNotice', '')
    show('displayWaiting', '')
    $('displayCalls').hidden = true
    show('displayJoinTitle', 'Ask staff for help')
    show('displayJoinHint', missing ? 'Ask staff for the current queue link.'
      : 'Check your private ticket or ask staff if your number has been called.')
    $('displayAssist').hidden = true
    $('visitorView').href = joinUrl(queue)
    $('displayQr').hidden = true
    $('displayJoinLink').hidden = true
    renderedJoin = undefined
    show('connection', error.code === 'offline' ? 'This display will update when it reconnects.'
      : error.retryable ? 'Trying to reconnect…' : '')
    return true
  })
}
