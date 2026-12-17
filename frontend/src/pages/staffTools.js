import { $, show, run } from '../shared/ui.js'
import { formatTime, label } from '../shared/tickets.js'
import { displayUrl, joinUrl, ticketUrl } from '../shared/queueContext.js'
import { createQrView } from '../components/arrivals.js'

export function mountStaffTools({ issueJoinCode, refreshTotals }) {
  const dialog = $('shareDialog')
  const drawQr = createQrView($('shareQr'), () => show('shareStatus', 'The QR could not be loaded. You can still copy or open the link.'))
  let handoff
  let activeLink

  function share({ title, description, url, qrLabel }) {
    show('shareTitle', title)
    show('shareDescription', description)
    show('shareStatus', '')
    activeLink = url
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
  $('printShare').onclick = () => window.print()
  dialog.onclose = () => {
    activeLink = undefined
    $('shareLink').removeAttribute('href')
    drawQr('', '')
  }

  $('makeJoinCode').onclick = () => run($('makeJoinCode'), async () => {
    const entry = await issueJoinCode()
    if (!entry) return
    const { queue, code, expiresAt } = entry
    $('openDisplay').href = displayUrl(queue, code, expiresAt)
    share({
      title: 'Join this queue',
      description: 'Share this QR at the venue. It expires at ' + formatTime(expiresAt) + '.',
      url: joinUrl(queue, code),
      qrLabel: 'Open the join page'
    })
  })

  $('cancelPause').onclick = () => $('pauseDialog').close()
  $('refreshMetrics').onclick = () => run($('refreshMetrics'), refreshTotals)

  return {
    setHandoff(number, key, queue) {
      handoff = {
        title: 'Walk-in ticket ' + label(number),
        description: 'Give this private ticket QR to the visitor. Anyone with the link can view their ticket.',
        url: ticketUrl(key, queue),
        qrLabel: 'Open walk-in ticket ' + label(number)
      }
      show('showHandoff', 'Share walk-in ' + label(number))
      $('showHandoff').hidden = false
    },
    reset() {
      if (dialog.open) dialog.close()
      if ($('pauseDialog').open) $('pauseDialog').close()
      handoff = undefined
      $('showHandoff').hidden = true
    }
  }
}
