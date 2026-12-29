import { fail } from '../http/errors.js'
import { changeAccount } from './operator.js'
import { issueReset, issueSetup, saveDetails } from './staff-auth.js'

const labels = {
  company: 'Created company and administrator', admin: 'Added administrator', staff: 'Added staff',
  assign: 'Changed queue access', disable: 'Disabled account', reissue: 'Reissued invitation',
  edit: 'Edited account', reset: 'Issued password reset', enable: 'Enabled account', revoke: 'Revoked sessions',
  archive: 'Archived account', suspend: 'Suspended company', resume: 'Resumed company', rename: 'Renamed company'
}

function changeCompany(repo, { action, companyId, label }) {
  if (!repo.companyExists(companyId)) fail(404, 'Company unavailable.')
  if (action === 'rename') {
    repo.renameCompany(companyId, label.trim())
    repo.advanceSettings(companyId, repo.companySettings(companyId).revision)
    return
  }
  if (action === 'suspend' && repo.unresolvedCompany(companyId)) {
    fail(409, 'Finish waiting and active visits before suspending this company.')
  }
  repo.setSuspended(companyId, action === 'suspend')
}

function manage(repo, principal, change) {
  const { username, action, label, queues, details } = change
  const product = principal.role === 'product'
  const companyId = product ? change.companyId : principal.companyId
  if (!product && change.companyId !== undefined && change.companyId !== companyId) fail(403, 'Choose your own company.')
  if (['rename','suspend','resume'].includes(action)) {
    if (!product) fail(403, 'Product administrator access is required.')
    return changeCompany(repo, change)
  }
  if (['company','admin','staff'].includes(action)) {
    if (product ? action === 'staff' : action !== 'staff') fail(403, 'This account type is outside your permissions.')
    if (repo.suspended(companyId)) fail(409, 'Resume this company first.')
    const args = action === 'company' ? [companyId, label, username] : [companyId, username, ...(action === 'staff' ? queues : [])]
    const token = changeAccount(repo, action, args)
    saveDetails(repo, repo.account(username), details)
    return token
  }

  const account = repo.account(username)
  if (!account || (product ? account.role !== 'admin' : account.role !== 'staff' || account.companyId !== principal.companyId)) {
    fail(403, 'This account is outside your permissions.')
  }
  if (repo.suspended(account.companyId) && !['disable','archive','revoke'].includes(action)) {
    fail(409, 'Resume this company first.')
  }
  if (action === 'enable') {
    if (!account.disabled) fail(400, 'This account is already active.')
    repo.changeAccess(username, false, false)
    if (!account.verifier) return issueSetup(repo, username)
    return
  }
  if (action === 'archive') {
    repo.changeAccess(username, true, true)
    return
  }
  if (account.disabled) fail(400, 'Enable this account before editing it.')
  if (action === 'edit') {
    if (queues && !product) changeAccount(repo, 'assign', [username, ...queues])
    saveDetails(repo, account, details)
    if (details.email !== undefined && account.email !== details.email && !account.verifier) return issueSetup(repo, username)
    return
  }
  if (action === 'reset') {
    if (!account.verifier) fail(400, 'Reissue the invitation for this account.')
    return issueReset(repo, username, 'admin')
  }
  if (action === 'revoke') {
    repo.revoke(username)
    return
  }
  if (action === 'assign' && !product) return changeAccount(repo, action, [username, ...queues])
  if (['disable','reissue'].includes(action)) return changeAccount(repo, action, [username])
  fail(400, 'Unknown account action.')
}

export function createPlatform(repo, mailer) {
  return async (principal, change) => {
    const companyId = principal.role === 'product' ? null : principal.companyId
    if (principal.role !== 'product' && (principal.role !== 'admin' || !companyId)) fail(403, 'Administrator access is required.')
    const snapshot = () => ({ ...repo.platformSnapshot(companyId), mailEnabled: mailer.enabled })
    if (!change) return repo.read(snapshot)
    const result = repo.write(() => {
      if (!repo.session(principal.tokenHash)) fail(401, 'Sign in again.')
      if (repo.accessRevision(companyId) !== change.revision) {
        fail(409, 'Companies or accounts have changed. Refresh before saving again.')
      }
      const setupToken = manage(repo, principal, change)
      const { action, username } = change
      if (['reset', 'revoke'].includes(action)) repo.advanceAccess(companyId)
      const target = action === 'company' ? change.companyId + ' / ' + username :
        ['rename','suspend','resume'].includes(action) ? change.companyId : username
      repo.audit(principal.username, labels[action], target, companyId)
      return { ...snapshot(), setupToken }
    })
    if (result.setupToken) {
      const account = result.accounts.find(a => a.username === change.username)
      result.delivery = await mailer.deliver(account, result.setupToken, change.action === 'reset')
    }
    return result
  }
}
