import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { closeSync, lstatSync, mkdirSync, openSync, realpathSync, unlinkSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { openRepository } from '../backend/repositories/tickets.js'
import { importPilot, saveDetails, setPassword } from '../backend/services/staff-auth.js'

const directory = resolve('data', 'judge-demo')
const database = join(directory, 'queue.sqlite')
const applicationId = 0x5651444d
const queueId = 'north-general'
const counters = [
  { id: 'counter-1', label: 'Counter 1' },
  { id: 'counter-2', label: 'Counter 2' }
]
const queues = [
  { id: queueId, company: 'north-clinic', location: 'central', locationLabel: 'Central Branch',
    label: 'General service', ticketPrefix: 'A', counters },
  { id: 'north-billing', company: 'north-clinic', location: 'central', locationLabel: 'Central Branch',
    label: 'Billing', ticketPrefix: 'B', counters: [{ id: 'billing-desk', label: 'Billing desk' }] },
  { id: 'south-general', company: 'south-clinic', location: 'main', locationLabel: 'Main Branch',
    label: 'General service', ticketPrefix: 'S', counters }
]
const users = [
  { username: 'demo.owner', role: 'product', company: null, name: 'Demo Product Admin', path: '/admin' },
  { username: 'demo.manager', role: 'admin', company: 'north-clinic', name: 'Demo Company Admin', path: '/staff' },
  { username: 'demo.staff', role: 'staff', company: 'north-clinic', name: 'Demo Staff', path: '/staff?q=north-general' }
]

function inspect(file) {
  try {
    const info = lstatSync(file)
    if (!info.isFile() || info.nlink !== 1) throw Error('Expected an ordinary demo file at ' + file)
    return true
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
    return false
  }
}

function assertDemoDatabase() {
  const handle = new DatabaseSync(database, { readOnly: true })
  try {
    if (handle.prepare('PRAGMA application_id').get().application_id !== applicationId) {
      throw Error('The database is not marked as a Virtual Queue demo. Move it somewhere safe before continuing.')
    }
  } finally { handle.close() }
}

function createDemoDatabase() {
  closeSync(openSync(database, 'wx', 0o600))
  const handle = new DatabaseSync(database)
  try { handle.exec('PRAGMA application_id = ' + applicationId) } finally { handle.close() }
}

function seed(repository) {
  importPilot(repository, { queues, staff: [] })
  repository.renameCompany('north-clinic', 'North Clinic')
  repository.renameCompany('south-clinic', 'South Clinic')
  for (const user of users) {
    repository.addAccount(user.username, user.role, user.company)
    saveDetails(repository, repository.account(user.username), {
      fullName: user.name, email: user.username + '@example.test', employeeId: user.role === 'staff' ? 'DEMO-01' : ''
    })
  }
  repository.assignQueues('demo.staff', [queueId, 'north-billing'])
  for (const queue of queues) {
    const [counter] = repository.counters(queue.id, repository.now())
    for (let index = 0; index < 6; index++) {
      const end = new Date()
      end.setDate(end.getDate() - 1 - index % 3)
      end.setHours(11, 15 + index * 5, 0, 0)
      const completed = Math.floor(end.getTime() / 1000)
      const hash = randomBytes(32).toString('hex')
      repository.insert(hash, index % 2 ? 'walk-in' : 'visitor', queue.id, completed - 420 - index * 15)
      const { id } = repository.find(hash)
      repository.markCalled(id, counter.id, completed - 280, completed - 100)
      repository.arrive(id, completed - 210 - index * 5)
      repository.resolve(id, 'completed', completed)
      repository.event(queue.id, 'completed', completed)
    }
  }
}

async function main() {
  const [mode, extra] = process.argv.slice(2)
  if (extra || (mode !== undefined && mode !== '--reset')) throw Error('Use npm run demo or npm run demo:reset.')
  const project = realpathSync('.')
  for (const folder of [join(project, 'data'), join(project, 'data', 'judge-demo')]) {
    mkdirSync(folder, { recursive: true, mode: 0o700 })
    const info = lstatSync(folder)
    if (!info.isDirectory() || info.isSymbolicLink()) throw Error('Expected a local demo directory at ' + folder)
  }
  const lockPath = join(directory, 'launcher.sqlite')
  inspect(lockPath)
  const lock = new DatabaseSync(lockPath, { timeout: 0 })
  try {
    lock.exec('BEGIN IMMEDIATE')
  } catch (error) {
    lock.close()
    if ((error.errcode & 255) === 5) throw Error('The demo is already running. Stop it with Ctrl+C before starting or resetting it.')
    throw error
  }
  process.once('exit', () => lock.close())

  for (const suffix of ['-journal', '-wal', '-shm']) inspect(database + suffix)
  if (inspect(database)) {
    assertDemoDatabase()
    if (mode === '--reset') {
      // Opening the marked database for writing lets SQLite recover any interrupted transaction first.
      const previous = new DatabaseSync(database)
      try { previous.exec('PRAGMA journal_mode = DELETE') } finally { previous.close() }
      unlinkSync(database)
    }
  }
  if (!inspect(database)) createDemoDatabase()

  const password = randomBytes(18).toString('base64url')
  const repository = openRepository(database)
  try {
    repository.write(() => {
      if (!repository.installed()) seed(repository)
      for (const user of users) setPassword(repository, user.username, password)
    })
  } finally { repository.close() }

  if (mode === '--reset') {
    console.log('Local demo reset. Run npm run demo to start it.')
    return
  }

  // Use the normal HTTP server with the isolated database and no inherited deployment settings.
  process.env.QUEUE_DB = database
  process.env.PORT = '0'
  process.env.RETURN_WINDOW_SECONDS = '180'
  for (const key of ['STAFF_KEY', 'QUEUE_PILOT_CONFIG', 'QUEUE_MAIL_KEY', 'QUEUE_MAIL_FROM', 'QUEUE_ORIGIN']) delete process.env[key]
  const { server } = await import('../backend/server.js')
  if (!server.listening) await once(server, 'listening')
  const origin = 'http://127.0.0.1:' + server.address().port
  console.log('\nVirtual Queue local demo')
  console.log('Visitor        ' + origin + '/?q=' + queueId)
  console.log('Public display ' + origin + '/display?q=' + queueId)
  for (const { name, username, path } of users) console.log(name + '   ' + origin + path + '   ' + username)
  console.log('Password for all demo accounts in this run: ' + password)
  console.log('Stop with Ctrl+C. To start over, run npm run demo:reset, then npm run demo.\n')
}

try { await main() }
catch (error) {
  console.error('Local demo: ' + error.message)
  process.exitCode = 1
}
