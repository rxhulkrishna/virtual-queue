import { fail } from './errors.js'

const usernameValid = value => typeof value === 'string' && /^[a-z0-9][a-z0-9._-]{0,63}$/.test(value)
const slugValid = value => typeof value === 'string' && value.length <= 64 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value)

export function validatePassword(password) {
  if (typeof password !== 'string' || password.length < 16 || password.length > 256) {
    fail(400, 'Choose a password with 16 to 256 characters.')
  }
}

export function bootstrapRequest({ token, username, password, email }) {
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) fail(400, 'Open the full setup link.')
  if (!usernameValid(username)) fail(400, 'Enter a lowercase username of up to 64 characters.')
  validatePassword(password)
  return { token, username, password, email: email === undefined ? undefined : emailAddress(email) }
}

export function emailAddress(input) {
  if (typeof input !== 'string' || input.length > 254 ||
      !/^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/.test(input.trim())) {
    fail(400, 'Enter a valid email address.')
  }
  return input.trim().toLowerCase()
}

function details({ fullName, email, employeeId }) {
  const result = {}
  for (const [name, value, limit] of [['fullName',fullName,80],['employeeId',employeeId,48]]) {
    if (value === undefined) continue
    if (typeof value !== 'string' || value.length > limit || /[\u0000-\u001F]/.test(value)) fail(400, 'Check the name or employee ID.')
    result[name] = value.trim()
  }
  if (email !== undefined) result.email = email === '' ? '' : emailAddress(email)
  return result
}

export function personalChange({ action, currentPassword, password, fullName, email }) {
  if (action === undefined || action === 'logoutAll') return { action }
  if (!['profile', 'password'].includes(action)) fail(400, 'Unknown account action.')
  if (typeof currentPassword !== 'string' || !currentPassword || currentPassword.length > 256) fail(400, 'Enter your current password.')
  if (action === 'password') validatePassword(password)
  return { action, currentPassword, password, details: details({ fullName, email }) }
}

export function platformChange(body) {
  const { revision, action, username, companyId, label, queues } = body
  if (action === undefined) return
  if (!Number.isSafeInteger(revision) || revision < 0) fail(400, 'Refresh the page before making changes.')
  if (!['suspend','resume','rename'].includes(action) && !usernameValid(username)) fail(400, 'Enter a valid username.')
  if (['company','admin','rename','suspend','resume'].includes(action) && !slugValid(companyId)) fail(400, 'Enter a valid company ID.')
  if (['company','rename'].includes(action) && (typeof label !== 'string' || !label.trim() || label.length > 80)) {
    fail(400, 'Enter a company name of up to 80 characters.')
  }
  if (['assign','staff'].includes(action) || (action === 'edit' && queues !== undefined)) {
    if (!Array.isArray(queues) || !queues.length || !queues.every(slugValid)) fail(400, 'Select at least one queue.')
  }
  return { action, revision, username, companyId, label, queues, details: details(body) }
}
