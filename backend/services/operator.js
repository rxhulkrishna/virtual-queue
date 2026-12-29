import { fail } from '../http/errors.js'
import { importPilot, issueSetup } from './staff-auth.js'

function check(condition, message) {
  if (!condition) fail(400, message)
}

function checkUsername(username) {
  check(username && /^[a-z0-9][a-z0-9._-]{0,63}$/.test(username), 'Use a lowercase username of up to 64 characters.')
}

function assign(repo, username, companyId, queues) {
  check(queues.length, 'Specify at least one queue.')
  check(queues.every(id => repo.queue(id)?.companyId === companyId), 'Choose active queues belonging to this company.')
  repo.assignQueues(username, queues)
}

export function operate(repo, action, args, pilot) {
  return repo.write(() => {
    if (action === 'import') {
      check(!repo.installed(), 'The database is already configured. Use Company settings to make changes.')
      check(!args.length && pilot, 'Set QUEUE_PILOT_CONFIG before importing.')
      importPilot(repo, pilot)
      repo.audit('Operator', 'Imported pilot configuration', 'Installation')
      return
    }
    if (!repo.installed()) {
      if (pilot) importPilot(repo, pilot)
      else {
        check(action === 'company' && !repo.hasPilotData(),
          'Import your original QUEUE_PILOT_CONFIG first, or create a company in an empty database.')
        repo.provision([])
        repo.markInstalled('operator')
      }
    }
    const token = changeAccount(repo, action, args)
    const username = args[action === 'company' ? 2 : ['staff','admin'].includes(action) ? 1 : 0]
    const account = repo.account(username)
    const events = { company: 'Created company and administrator', staff: 'Added staff', admin: 'Added administrator',
      assign: 'Changed queue access', disable: 'Disabled account', reissue: 'Reissued invitation' }
    repo.audit('Operator', events[action], username, account.role === 'staff' ? account.companyId : null)
    return token
  })
}

export function changeAccount(repo, action, args) {
  if (['company', 'admin', 'staff'].includes(action)) {
    const [companyId, ...rest] = args
    check(companyId && companyId.length <= 64 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(companyId),
      'Use a lowercase company ID with letters, numbers and single hyphens.')
    if (action === 'company') {
      const label = rest.shift()?.trim()
      check(label && label.length <= 80 && rest.length === 1, 'Expected company ID, company name and admin username.')
      check(!repo.companyExists(companyId), 'Company already exists. Use admin to add an administrator.')
      repo.addCompany(companyId, label)
    } else {
      check(repo.companyExists(companyId), 'Unknown company.')
    }
    const [username, ...queues] = rest
    checkUsername(username)
    check(!repo.account(username), 'Username already exists. Use reissue for a pending account.')
    const role = action === 'staff' ? 'staff' : 'admin'
    repo.addAccount(username, role, companyId)
    if (role === 'staff') assign(repo, username, companyId, queues)
    else check(!queues.length, 'Administrators have access to all their company queues.')
    return issueSetup(repo, username)
  }
  const [username, ...queues] = args
  checkUsername(username)
  const account = repo.account(username)
  check(account && account.role !== 'product', 'Unknown account.')
  if (action === 'assign') {
    check(account.role === 'staff' && !account.disabled && account.companyId,
      'Assign queues to an enabled single-company staff account.')
    assign(repo, username, account.companyId, queues)
    return
  }
  check(!queues.length, 'Expected a username only.')
  if (action === 'disable') {
    repo.disableAccount(username)
    return
  }
  check(action === 'reissue' && !account.disabled && !account.verifier, 'Only pending accounts can receive a new setup link.')
  return issueSetup(repo, username)
}
