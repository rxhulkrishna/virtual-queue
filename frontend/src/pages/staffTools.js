import { $, show, run } from '../shared/ui.js'
import { formatTime, label } from '../shared/tickets.js'
import { displayUrl, joinUrl, ticketUrl } from '../shared/queueContext.js'
import { createQrView } from '../components/arrivals.js'

export function mountStaffTools({ getQueue, issueJoinCode, refreshTotals }) {
  const dialog = $('shareDialog')
  let handoff
  let temporaryEntry
  let activeLink
  let activeExpiry
  const drawQr = createQrView($('shareQr'), () => {
    $('printShare').disabled = dialog.dataset.format !== 'slip'
    show('shareStatus', 'The QR is unavailable. Copy or open the link to share it.')
  }, () => {
    if (activeExpiry && activeExpiry <= Date.now() / 1000) return
    $('printShare').disabled = false
    show('shareStatus', '')
  })

  function share({ title, number, description, url, qrLabel, format, expiresAt, location, service }) {
    dialog.dataset.format = format
    show('shareTitleText', title)
    show('shareNumber', number || '')
    $('shareNumber').hidden = !number
    show('shareLocation', location)
    show('shareService', service === location ? '' : service)
    show('shareDescription', description)
    const expiry = expiresAt && new Date(expiresAt * 1000).toLocaleDateString()
    show('shareExpiry', expiry ? 'Expires ' + expiry + ' at ' + formatTime(expiresAt) : '')
    $('shareExpiry').hidden = !expiresAt
    show('shareStatus', 'Preparing the QR…')
    show('printShare', format === 'slip' ? 'Print ticket slip' : 'Print entry sign')
    $('printShare').disabled = true
    activeLink = url
    activeExpiry = expiresAt
    $('shareLink').href = url
    dialog.showModal()
    drawQr(url.href, qrLabel)
  }

  $('showHandoff').onclick = () => {
    if (handoff) share(handoff)
  }
  $('copyShare').onclick = () => run($('copyShare'), async () => {
    if (!activeLink) return
    try {
      await navigator.clipboard.writeText(activeLink.href)
      show('shareStatus', 'Link copied.')
    } catch {
      show('shareStatus', 'Clipboard access is unavailable. Use Open link to share or print the QR instead.')
    }
  })
  $('printShare').onclick = () => {
    if (!activeExpiry || activeExpiry > Date.now() / 1000) window.print()
    else show('shareStatus', 'This temporary QR expired. Create a new one before printing.')
  }
  dialog.onclose = () => {
    activeLink = undefined
    activeExpiry = undefined
    $('shareLink').removeAttribute('href')
    drawQr('', '')
  }

  function showJoinSign(queue, entry) {
    share({
      title: 'Join the queue',
      location: queue.location,
      service: queue.label,
      description: 'Scan with your phone camera and confirm to join. Ask staff for a ticket if you need help.',
      url: joinUrl(queue.queue, entry?.code),
      qrLabel: 'Open the join page',
      format: 'sign',
      expiresAt: entry?.expiresAt
    })
  }

  function updatePreview(queue) {
    if (temporaryEntry?.expiresAt <= Date.now() / 1000) temporaryEntry = undefined
    if (dialog.open && activeExpiry && activeExpiry <= Date.now() / 1000) {
      $('printShare').disabled = true
      show('shareStatus', 'This temporary QR expired. Close this preview and create a new code.')
    }
    const canPreview = queue && (!queue.joinCodeRequired || temporaryEntry)
    $('openJoinSign').disabled = !canPreview
    show('openJoinSign', temporaryEntry ? 'Preview current entry sign' : 'Preview entry sign')
  }

  $('openJoinSign').onclick = () => {
    const queue = getQueue()
    updatePreview(queue)
    if (!$('openJoinSign').disabled) showJoinSign(queue, temporaryEntry)
  }

  $('makeJoinCode').onclick = () => run($('makeJoinCode'), async () => {
    const entry = await issueJoinCode()
    if (!entry) return
    const { queue, code, expiresAt } = entry
    temporaryEntry = entry
    $('openDisplay').href = displayUrl(queue, code, expiresAt)
    const context = getQueue()
    updatePreview(context)
    showJoinSign(context, entry)
  })

  $('cancelPause').onclick = () => $('pauseDialog').close()
  $('refreshMetrics').onclick = () => run($('refreshMetrics'), refreshTotals)

  return {
    updatePreview,
    updateHandoff(data) {
      if (!handoff) return
      const ticket = data.active?.id === handoff.id ? data.active : data.waiting.find(item => item.id === handoff.id)
      if (ticket && ticket.trackingVersion !== handoff.trackingVersion) {
        handoff = undefined
        $('showHandoff').hidden = true
        if (dialog.dataset.format === 'slip' && dialog.open) dialog.close()
      }
    },
    setHandoff({ id, number, trackingVersion }, key, queue) {
      const { label: service, location } = getQueue()
      handoff = {
        id,
        trackingVersion,
        title: 'Walk-in ticket',
        number: label(number),
        description: 'Keep this slip and listen for your number. Scan to follow your place in line. Keep the QR private.',
        url: ticketUrl(key, queue),
        qrLabel: 'Open walk-in ticket ' + label(number),
        location,
        service,
        format: 'slip'
      }
      show('showHandoff', 'Share walk-in ' + label(number))
      $('showHandoff').hidden = false
    },
    reset() {
      if (dialog.open) dialog.close()
      if ($('pauseDialog').open) $('pauseDialog').close()
      handoff = undefined
      temporaryEntry = undefined
      updatePreview()
      $('showHandoff').hidden = true
    }
  }
}
