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
  if (!response.ok) throw Error(data.error)
  return data
}

export const api = {
  summary: () => post('queue', {}),
  join: key => post('join', { key }),
  ticket: key => post('ticket', { key }),
  dashboard: staffKey => post('staff/queue', {}, staffKey),
  walkIn: (staffKey, key) => post('staff/walk-in', { key }, staffKey),
  call: (staffKey, head) => post('staff/call', { head }, staffKey)
}
