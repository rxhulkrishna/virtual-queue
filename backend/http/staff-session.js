import { fail } from './errors.js'

const COOKIE_NAME = 'vq_staff'
const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]'])

function secureOrigin(headers) {
  const { origin, host } = headers
  const fetchSite = headers['sec-fetch-site']
  let source
  if (origin && host && /^[a-z0-9.:[\]-]+$/i.test(host) && (!fetchSite || fetchSite === 'same-origin')) {
    try {
      source = new URL(origin)
      if (source.origin !== origin || new URL(source.protocol + '//' + host).origin !== origin) source = undefined
    } catch {
      source = undefined
    }
  }
  if (!source) fail(403, 'Use staff sign-in from this site.')
  if (source.protocol === 'https:') return true
  if (source.protocol === 'http:' && LOOPBACK.has(source.hostname)) return false
  fail(403, 'Staff browser sessions require HTTPS.')
}

function staffCookie(header) {
  const cookies = header?.split(';').map(cookie => cookie.trim()).filter(cookie => cookie.startsWith(COOKIE_NAME + '='))
  if (cookies?.length !== 1) return
  const value = cookies[0].slice(COOKIE_NAME.length + 1)
  if (/^[a-f0-9]{64}$/.test(value)) return value
}

function setCookie(response, token, maxAge, secure) {
  response.setHeader('Set-Cookie', COOKIE_NAME + '=' + token +
    '; Path=/api; HttpOnly; SameSite=Strict; Max-Age=' + maxAge + (secure ? '; Secure' : ''))
}

export function handleStaffSession({ path, body, request, response, route, staffAuth }) {
  const headers = request.headers
  const authorization = headers.authorization
  const address = request.socket.remoteAddress
  const dispatch = (auth, cookieSession = false) => route(path, body, auth, address, {
    cookieSession, expectedUsername: headers['x-staff-username']
  })

  if (path === '/api/staff/login') {
    if (body.sessionCookie !== true) return dispatch(authorization)
    const secure = secureOrigin(headers)
    const previous = staffCookie(headers.cookie)
    const { token, ...session } = dispatch()
    if (previous) {
      const priorSession = staffAuth.identify('Bearer ' + previous, { allowDemo: false })
      if (priorSession) staffAuth.logout(priorSession)
    }
    setCookie(response, token, Math.max(0, session.expiresAt - Math.floor(Date.now() / 1000)), secure)
    return { username: body.username, ...session }
  }

  const staff = path.startsWith('/api/staff/') || path.startsWith('/api/admin/') || (path === '/api/events' && body.view === 'staff')
  if (!staff || authorization !== undefined) return dispatch(authorization)
  const token = staffCookie(headers.cookie)

  if (path === '/api/staff/logout' || (path === '/api/staff/account' && ['logoutAll','password'].includes(body.action))) {
    const secure = secureOrigin(headers)
    const result = dispatch(token && 'Bearer ' + token, true)
    setCookie(response, '', 0, secure)
    return result
  }
  if (!token) return dispatch()
  secureOrigin(headers)
  return dispatch('Bearer ' + token, true)
}
