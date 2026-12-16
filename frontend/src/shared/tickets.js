export const label = id => id ? 'A' + String(id).padStart(3, '0') : '—'
export const token = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), n => n.toString(16).padStart(2,'0')).join('')
