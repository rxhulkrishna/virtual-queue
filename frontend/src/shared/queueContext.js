export const DEFAULT_QUEUE = 'main'

export function selectedQueue() {
  return new URLSearchParams(location.search).get('q') || DEFAULT_QUEUE
}

export function queueUrl(path, queue = selectedQueue()) {
  const url = new URL(path, location.origin)
  if (queue !== DEFAULT_QUEUE) url.searchParams.set('q', queue)
  return url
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

export function entryRestriction(queue) {
  const intake = queue?.intake
  if (intake?.state === 'ended') {
    return { label: 'Closed', notice: 'Service has ended. ' + (intake.message || 'Ask staff when service will reopen.') }
  }
  if (intake?.state === 'draining') {
    const status = queue.paused ? 'New entries are closed and calls are paused.' : 'Only existing tickets are being served.'
    return { label: 'Closing', notice: [status, intake.message, queue.paused && queue.message].filter(Boolean).join(' ') }
  }
  if (queue?.paused) {
    return { label: 'Paused', notice: 'Joining is paused. ' + (queue.message || 'Ask staff when the queue will reopen.') }
  }
  if (queue?.availability?.blocked) {
    return queue.availability.paused
      ? { label: 'Paused', notice: 'No counters are open for new tickets. Joining resumes when a counter is available.' }
      : { label: 'Closed', notice: 'All counters are closed. Ask staff when a counter will reopen.' }
  }
  if (intake?.full) {
    return { label: 'Full', notice: 'The queue is full. Entry will reopen when a waiting place becomes available.' }
  }
  return null
}

export function companyLabel(name, fallback = 'Virtual Queue') {
  return name && name !== 'demo-company' ? name : fallback
}
