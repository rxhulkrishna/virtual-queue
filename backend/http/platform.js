import { fail } from './errors.js'

const usernameValid = value => typeof value === 'string' && /^[a-z0-9][a-z0-9._-]{0,63}$/.test(value)
const slugValid = value => typeof value === 'string' && value.length <= 64 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value)

export function bootstrapRequest({ token, username, password }) {
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) fail(400, 'Open the full setup link.')
  if (!usernameValid(username)) fail(400, 'Enter a lowercase username of up to 64 characters.')
  if (typeof password !== 'string' || password.length < 16 || password.length > 256) {
    fail(400, 'Choose a password with 16 to 256 characters.')
  }
  return { token, username, password }
}

export function platformChange({ revision, action, username, companyId, label, queues }) {
  if (action === undefined) return
  if (!Number.isSafeInteger(revision) || revision < 0) fail(400, 'Refresh the page before making changes.')
  if (!usernameValid(username)) fail(400, 'Enter a valid username.')
  if (['company', 'admin', 'staff'].includes(action) && !slugValid(companyId)) fail(400, 'Enter a valid company ID.')
  if (['assign', 'staff'].includes(action) && (!Array.isArray(queues) || !queues.length || !queues.every(slugValid))) {
    fail(400, 'Select at least one queue.')
  }
  let args
  switch (action) {
    case 'company':
      if (typeof label !== 'string') fail(400, 'Enter the company name.')
      args = [companyId, label, username]
      break
    case 'admin': args = [companyId, username]; break
    case 'staff': args = [companyId, username, ...queues]; break
    case 'assign': args = [username, ...queues]; break
    case 'disable':
    case 'reissue': args = [username]; break
    default: fail(400, 'Unknown product admin action.')
  }
  return { action, args, revision }
}
