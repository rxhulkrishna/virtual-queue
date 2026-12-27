import { API_BASE, REQUEST_TIMEOUT_MS } from '../config/client.js'

export function request(body, staffKey, signal) {
  const headers = { 'Content-Type': 'application/json' }
  if (typeof staffKey === 'string' && staffKey) headers.Authorization = 'Bearer ' + staffKey
  else if (staffKey?.username) headers['X-Staff-Username'] = staffKey.username
  return { method: 'POST', credentials: 'same-origin', headers, body: JSON.stringify(body), signal }
}

const messages = {
  401: 'Sign in to continue.',
  403: 'You do not have access to this queue.',
  404: 'This item could not be found.',
  429: 'Too many requests. Try again in a moment.',
  503: 'Service is temporarily unavailable.'
}

export function connectionError(cause) {
  const offline = !navigator.onLine
  const timedOut = cause?.name === 'TimeoutError'
  const message = offline ? 'You’re offline. Check your connection.'
    : timedOut ? 'The server took too long to respond.' : 'Could not reach the server.'
  return Object.assign(Error(message), {
    code: offline ? 'offline' : timedOut ? 'timeout' : 'network', retryable: true
  })
}

async function post(path, body, staffKey) {
  if (!navigator.onLine) throw connectionError()
  let response, data
  try {
    response = await fetch(API_BASE + path, request(body, staffKey, AbortSignal.timeout(REQUEST_TIMEOUT_MS)))
    data = await response.json()
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw connectionError(error)
  }
  if (!response.ok || !data || typeof data !== 'object') {
    const status = response.ok ? 502 : response.status
    const message = data?.error || messages[status] || 'The server could not complete the request.'
    throw Object.assign(Error(message), {
      status, code: data?.code || 'invalid_response', requestId: data?.requestId,
      retryable: data?.retryable ?? (status >= 500 || status === 408 || status === 429)
    })
  }
  Object.defineProperty(data, 'queueVersion', { value: response.headers.get('X-Queue-Version') })
  return data
}

export const api = {
  qr: value => post('qr', { value }),
  summary: () => post('queue', {}),
  display: (queue, joinCode) => post('display', { queue, joinCode: joinCode || undefined }),
  join: (key, queue, joinCode) => post('join', { key, queue, joinCode: joinCode || undefined }),
  ticket: key => post('ticket', { key }),
  ticketAction: (key, action) => post('ticket/action', { key, action }),
  signIn: (username, password) => post('staff/login', { username, password, sessionCookie: true }),
  signOut: staffKey => post('staff/logout', {}, staffKey),
  profile: staffKey => post('staff/profile', {}, staffKey),
  dashboard: (staffKey, queue, counter, waitingVersion) => post('staff/queue', { queue, counter, waitingVersion }, staffKey),
  walkIn: (staffKey, key, queue) => post('staff/walk-in', { key, queue }, staffKey),
  call: (staffKey, { head, queue, counter, requestId, announce }) =>
    post('staff/call', { head, queue, counter, requestId, announce }, staffKey),
  announce: (staffKey, { id, queue, counter, requestId }) =>
    post('staff/announce', { id, queue, counter, requestId }, staffKey),
  async transfer(staffKey, { id, queue, counter, destination, requestId }) {
    const body = { id, queue, counter, destination, requestId }
    try {
      return await post('staff/transfer', body, staffKey)
    } catch (error) {
      if (error.status && error.status < 500) throw error
      // If the response was lost after commit, replay the same request exactly once.
      return post('staff/transfer', body, staffKey)
    }
  },
  visit: (staffKey, { id, action, queue, counter, announce }) =>
    post('staff/visit', { id, action, queue, counter, announce }, staffKey),
  checkIn: (staffKey, { code, queue, counter }) => post('staff/check-in', { code, queue, counter }, staffKey),
  pause: (staffKey, settings) => post('staff/pause', settings, staffKey),
  intake: (staffKey, { queue, action, revision, capacity, message }) =>
    post('staff/intake', { queue, action, revision, capacity, message }, staffKey),
  joinCode: (staffKey, queue) => post('staff/join-code', { queue }, staffKey),
  metrics: (staffKey, queue, start, end) => post('staff/metrics', { queue, start, end }, staffKey)
}
