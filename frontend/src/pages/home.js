import { api } from '../api/api.js'
import { $, show, run, poll } from '../shared/ui.js'
import { formatTime, token } from '../shared/tickets.js'
import { mountQueueStats } from '../components/queueStats.js'
import { queueTitle, readJoinCode, selectedQueue, ticketStorage, ticketUrl } from '../shared/queueContext.js'

function currentLocation() {
  if (!navigator.geolocation) return Promise.resolve(null)
  return new Promise(resolve => navigator.geolocation.getCurrentPosition(({ coords }) => {
    const { latitude, longitude, accuracy } = coords
    resolve({ latitude, longitude, accuracy })
  }, () => resolve(null), { enableHighAccuracy: true, maximumAge: 0, timeout: 10000 }))
}

export function mountHome() {
  const queue = selectedQueue()
  const storage = ticketStorage(queue)
  const renderStats = mountQueueStats('homeStats', 'count', 'current')
  let snapshot
  let ready = false
  let lastChecked

  function renderAction() {
    const { code } = readJoinCode()
    const saved = localStorage.getItem(storage.saved)
    const pending = localStorage.getItem(storage.pending)
    const intake = snapshot?.intake
    const unavailable = intake && (intake.state !== 'open' || intake.full)
    const blocked = unavailable || snapshot?.paused || (snapshot?.joinCodeRequired && !code)
    const venue = snapshot ? queueTitle(snapshot.label, snapshot.location) : 'this queue'
    show('homeTitle', saved ? 'Reopen your ticket' : pending ? 'Check your join request' : 'Join the queue')
    show('joinIntro', saved ? 'Open your saved ticket to see your place or visit outcome.'
      : pending ? 'Your last request didn’t confirm. Retry to open your ticket or finish joining.'
        : 'Take a ticket for ' + venue + ' and follow your place in line.')
    show('joinAssist', saved || pending ? 'Ask staff if you need help with your ticket.'
      : 'Need help joining? Ask staff for a walk-in ticket.')
    show('join', saved ? 'Reopen my ticket' : pending ? 'Retry joining' : 'Join queue')
    $('join').disabled = !saved && !pending && (!ready || Boolean(blocked))
    $('joinLocationHint').hidden = !snapshot?.geolocationRequired || Boolean(saved || blocked)
    let notice = ''
    if (intake?.state === 'ended') notice = intake.message || 'Service has ended. Ask staff when it will reopen.'
    else if (intake?.state === 'draining') notice = intake.message || 'The queue is serving existing tickets. Ask staff when you can join.'
    else if (snapshot?.paused) notice = 'Joining is paused. ' + (snapshot.message || 'Ask staff when the queue will reopen.')
    else if (intake?.full) notice = 'The queue is full. Try again when a spot becomes available.'
    else if (snapshot?.joinCodeRequired && !code) notice = 'Scan the current join QR at the venue or ask staff for a ticket.'
    show('joinNotice', notice)
    $('joinNotice').hidden = !notice
  }

  poll(() => api.display(queue), data => {
    ready = true
    snapshot = data
    lastChecked = formatTime(Date.now() / 1000)
    renderStats({ count: data.count, current: data.calls[0]?.id })
    show('boardTitle', data.label)
    renderAction()
  }, (error, stop) => {
    ready = false
    renderAction()
    if (error.status === 400 || error.status === 404) {
      stop()
      show('connection', 'This queue link is unavailable. Check the link or ask staff for help.')
    } else {
      show('connection', lastChecked
        ? 'Live queue updates paused. Last checked at ' + lastChecked + '. Retrying…'
        : 'Connecting to the queue. Ask staff for help if you need a ticket now.')
    }
    return true
  })

  renderAction()
  window.addEventListener('storage', renderAction)
  window.addEventListener('pageshow', renderAction)
  window.addEventListener('hashchange', renderAction)
  $('join').onclick = async () => {
    await run($('join'), async () => {
      await navigator.locks.request(storage.lock, async () => {
        let key = localStorage.getItem(storage.saved)
        if (!key) {
          const pending = localStorage.getItem(storage.pending)
          key = pending || token()
          try {
            // A confirmed prior join can be recovered without prompting for location again.
            let recovered = false
            if (pending && snapshot?.geolocationRequired) {
              try {
                await api.ticket(key)
                recovered = true
              } catch (error) {
                if (error.status !== 404) throw error
              }
            }
            if (!recovered) {
              const coordinates = snapshot?.geolocationRequired ? await currentLocation() : undefined
              if (coordinates === null) {
                show('error', 'Your browser couldn’t check your location. Allow location access or ask staff for a walk-in ticket.')
                return
              }
              localStorage.setItem(storage.pending, key)
              await api.join(key, queue, readJoinCode().code, coordinates)
            }
          } catch (error) {
            const unavailable = error.status === 400 || error.status === 404
            if (unavailable || error.status === 403 || error.status === 409) {
              if (!pending) localStorage.removeItem(storage.pending)
              if (unavailable) ready = false
              show('error', unavailable ? 'This join link is unavailable. Check the link or ask staff for help.' : error.message)
              return
            }
            if (error.status !== 410) throw error
          }
          localStorage.setItem(storage.saved, key)
          localStorage.removeItem(storage.pending)
        }
        location.assign(ticketUrl(key, queue))
      })
    })
    renderAction()
  }
}
