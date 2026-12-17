import { API_BASE, REQUEST_TIMEOUT_MS } from '../config/client.js'

async function post(path, body, staffKey) {
  const headers = { 'Content-Type': 'application/json' }
  if (staffKey) headers.Authorization = 'Bearer ' + staffKey

  const response = await fetch(API_BASE + path, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  })
  const data = await response.json()
  if (!response.ok) throw Object.assign(Error(data.error), { status: response.status })
  return data
}

export const api = {
  summary: () => post('queue', {}),
  display: queue => post('display', { queue }),
  join: (key, queue, joinCode) => post('join', { key, queue, joinCode: joinCode || undefined }),
  ticket: key => post('ticket', { key }),
  ticketAction: (key, action) => post('ticket/action', { key, action }),
  signIn: (username, password) => post('staff/login', { username, password }),
  signOut: staffKey => post('staff/logout', {}, staffKey),
  profile: staffKey => post('staff/profile', {}, staffKey),
  dashboard: (staffKey, queue, counter) => post('staff/queue', { queue, counter }, staffKey),
  walkIn: (staffKey, key, queue) => post('staff/walk-in', { key, queue }, staffKey),
  call: (staffKey, { head, queue, counter, requestId }) => post('staff/call', { head, queue, counter, requestId }, staffKey),
  visit: (staffKey, { id, action, queue, counter }) => post('staff/visit', { id, action, queue, counter }, staffKey),
  checkIn: (staffKey, { code, queue, counter }) => post('staff/check-in', { code, queue, counter }, staffKey),
  pause: (staffKey, { queue, counter, paused, message }) => post('staff/pause', { queue, counter, paused, message }, staffKey),
  joinCode: (staffKey, queue) => post('staff/join-code', { queue }, staffKey),
  metrics: (staffKey, queue, start, end) => post('staff/metrics', { queue, start, end }, staffKey)
}
