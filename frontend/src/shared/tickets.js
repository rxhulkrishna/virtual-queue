export function label(id, prefix = 'A') {
  if (!id) return '—'
  const match = /^([A-Z])?(\d+)$/i.exec(id)
  return match ? (match[1] || prefix).toUpperCase() + match[2].padStart(3, '0') : '—'
}
export const token = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), n => n.toString(16).padStart(2,'0')).join('')

export const formatTime = seconds => new Date(seconds * 1000).toLocaleTimeString([], {
  hour: 'numeric', minute: '2-digit', second: '2-digit'
})

export function waitText(estimate) {
  if (!estimate) return ''
  const { low, high } = estimate
  return high <= 1 ? 'Estimated wait under 1 min' : 'Estimated wait ' + low + '–' + high + ' min'
}
