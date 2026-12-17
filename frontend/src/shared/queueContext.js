export const DEFAULT_QUEUE = 'main'

export function selectedQueue() {
  return new URLSearchParams(location.search).get('q') || DEFAULT_QUEUE
}

export function queueUrl(path, queue = selectedQueue()) {
  const url = new URL(path, location.origin)
  if (queue !== DEFAULT_QUEUE) url.searchParams.set('q', queue)
  return url
}

export function updateNavigation(queue = selectedQueue()) {
  for (const [id, path] of [['visitorNav', '/'], ['publicDisplay', '/display'], ['staffNav', '/staff']]) {
    const link = document.getElementById(id)
    const url = queueUrl(path, queue)
    if (path === location.pathname) {
      if (readJoinCode().code && queue === selectedQueue()) url.hash = location.hash
      link.setAttribute('aria-current', 'page')
    } else if (path === '/' && location.pathname === '/ticket') {
      link.setAttribute('aria-current', 'location')
    }
    link.href = url
  }
}

export function joinUrl(queue, code) {
  const url = queueUrl('/', queue)
  if (code) url.hash = new URLSearchParams({ join: code }).toString()
  return url
}

export function displayUrl(queue, code, expiresAt) {
  const url = queueUrl('/display', queue)
  if (code) url.hash = new URLSearchParams({ join: code, expires: expiresAt }).toString()
  return url
}

export function ticketUrl(key, queue) {
  const url = queueUrl('/ticket', queue)
  url.hash = key
  return url
}

export function ticketStorage(queue = selectedQueue()) {
  const suffix = queue === DEFAULT_QUEUE ? '' : ':' + queue
  return { saved: 'ticket' + suffix, pending: 'pendingTicket' + suffix, lock: 'join' + suffix }
}

export function readJoinCode() {
  const fragment = new URLSearchParams(location.hash.slice(1))
  return { code: fragment.get('join') || '', expiresAt: Number(fragment.get('expires')) }
}

export function queueTitle(label, locationName) {
  return locationName && locationName !== label ? locationName + ' · ' + label : label
}
