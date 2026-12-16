async function post(path, body, staffKey) {
  const response = await fetch('/api/' + path, {
    method: 'POST', body: JSON.stringify(body), signal: AbortSignal.timeout(8000),
    headers: { 'Content-Type': 'application/json', ...(staffKey && { Authorization: 'Bearer ' + staffKey }) }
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
