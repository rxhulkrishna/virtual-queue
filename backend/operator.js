import { pilotConfig } from './config/environment.js'
import { openRepository } from './repositories/tickets.js'
import { operate } from './services/operator.js'

const usage = `Usage: node backend/operator.js COMMAND
  company COMPANY_ID "Company name" ADMIN_USERNAME
  admin COMPANY_ID ADMIN_USERNAME
  staff COMPANY_ID USERNAME QUEUE_ID [QUEUE_ID ...]
  assign USERNAME QUEUE_ID [QUEUE_ID ...]
  disable USERNAME
  reissue USERNAME
  import`

function setupOrigin() {
  const origin = new URL(process.env.QUEUE_ORIGIN || 'http://127.0.0.1:' + (process.env.PORT || 3000))
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(origin.hostname)
  if (origin.href !== origin.origin + '/' || (origin.protocol !== 'https:' && !(local && origin.protocol === 'http:'))) {
    throw Error('Set QUEUE_ORIGIN to an HTTPS origin or a local development origin.')
  }
  return origin.origin
}

function main() {
  const [action, ...args] = process.argv.slice(2)
  if (!['company', 'admin', 'staff', 'assign', 'disable', 'reissue', 'import'].includes(action)) throw Error(usage)
  const origin = setupOrigin()
  const repo = openRepository(process.env.QUEUE_DB || 'data/queue.sqlite')
  try {
    const raw = !repo.installed() && process.env.QUEUE_PILOT_CONFIG
    const token = operate(repo, action, args, raw ? pilotConfig(raw) : null)
    if (token) console.log('Private setup link (expires in 24 hours)\n' + origin + '/setup#' + token)
    else console.log('Done.')
  } finally {
    repo.close()
  }
}

try {
  main()
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
