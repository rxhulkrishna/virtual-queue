import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { loadConfig, pilotConfig } from '../backend/config/environment.js'
import { openRepository } from '../backend/repositories/tickets.js'
import { createRouter } from '../backend/http/routes.js'
import { createBootstrap } from '../backend/services/bootstrap.js'
import { createMailer } from '../backend/services/mail.js'
import { createStaffAuth, importPilot } from '../backend/services/staff-auth.js'
import { fixture } from './fixture.js'

const secret = () => randomBytes(32).toString('hex')
const companyId = 'demo-company'
const email = 'worker@example.test'

async function environment(t) {
  const app = await fixture({ QUEUE_PILOT_CONFIG: JSON.stringify(pilotConfig()), STAFF_KEY: '' })
  t.after(() => app.close())
  const base = await app.start()
  const request = (path, body, auth, url = base) => fetch(url + '/api/' + path, {
    method: 'POST', body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json', ...(auth && { Authorization: 'Bearer ' + auth }) }
  })
  async function post(path, body, auth, expected = 200) {
    const response = await request(path, body, auth)
    const result = await response.json()
    assert.equal(response.status, expected, path + ' ' + (result.error || ''))
    return result
  }
  const read = auth => post('admin/platform', {}, auth)
  const save = async (auth, change, status) => post('admin/platform',
    { revision: (await read(auth)).revision, ...change }, auth, status)
  const login = async (user, status) => (await post('staff/login', user, null, status)).token
  const activate = async ({ setupToken }, username) => {
    const password = secret()
    await post('setup', { token: setupToken, password })
    return { username, password }
  }
  const owner = { username: 'owner', password: secret() }
  const token = new URL(readFileSync(app.database + '.admin-setup.txt', 'utf8').trim()).hash.slice(1)
  await post('admin/bootstrap', { token, ...owner })
  const product = await login(owner)
  const manager = await activate(await save(product, { action: 'admin', companyId, username: 'manager' }), 'manager')
  const admin = await login(manager)
  return { app, base, request, post, read, save, login, activate, product, manager, admin }
}

test('staff access is scoped to one company, reversible and recorded without secrets', async t => {
  const { post, read, save, login, activate, product, admin } = await environment(t)
  const username = 'worker'
  const invite = await save(admin, { action: 'staff', username, queues: ['main'], email })
  assert.equal(invite.delivery, 'manual')
  const worker = await activate(invite, username)
  const session = await login(worker)
  await post('admin/audit', {}, session, 403)
  const other = await login(await activate(await save(product,
    { action: 'company', companyId: 'branch', label: 'Branch', username: 'second' }), 'second'))
  assert.deepEqual((await read(other)).accounts, [])
  for (const actor of [other, product]) await save(actor, { action: 'reset', username }, 403)
  const edit = await save(admin, { action: 'edit', username, fullName: 'Alex', employeeId: '123' })
  assert.deepEqual(edit.accounts[0].queues, ['main'])
  const profile = await post('staff/account', {}, session)
  assert.equal(profile.fullName, 'Alex')
  assert.equal(profile.email, email)
  assert.equal(profile.employeeId, '123')
  assert.equal(profile.sessions[0].current, true)
  await save(admin, { action: 'revoke', username })
  await post('staff/account', {}, session, 401)
  for (const action of ['disable', 'archive']) {
    const active = await login(worker)
    const reset = await save(admin, { action: 'reset', username })
    const result = await save(admin, { action, username })
    assert.equal(result.accounts[0].status, action + 'd')
    await login(worker, 401)
    await save(admin, { action: 'enable', username })
    await post('setup', { token: reset.setupToken, password: secret() }, null, 410)
    await post('staff/profile', {}, active, 401)
  }
  const { events } = await post('admin/audit', {}, admin)
  assert.ok(events.some(row => row.action === 'Archived account' && row.target === username))
  assert.ok(events.every(row => row.companyId === companyId))
  for (const value of [email, invite.setupToken, worker.password, session]) assert.ok(!JSON.stringify(events).includes(value))
  for (const actor of [other, product]) assert.ok(!JSON.stringify(await post('admin/audit', {}, actor)).includes(username))
})

test('recovery links expire, replace earlier links and have a single winner across servers', async t => {
  const { app, base, request, post, read, save, login, product, admin, manager } = await environment(t)
  const alternate = await app.start()
  const change = { action: 'reset', username: manager.username, revision: (await read(product)).revision }
  const link = await save(product, change)
  await save(product, change, 409)
  const body = { token: link.setupToken, password: secret() }
  const replacement = await save(product, { action: 'reset', username: manager.username })
  await post('setup', body, null, 410)
  const db = new DatabaseSync(app.database)
  try { db.exec('UPDATE password_resets SET expiresAt=unixepoch()') } finally { db.close() }
  await post('setup', { ...body, token: replacement.setupToken }, null, 410)
  body.token = (await save(product, { action: 'reset', username: manager.username })).setupToken
  const attempts = await Promise.all([base, alternate].map(url => request('setup', body, null, url)))
  assert.deepEqual(attempts.map(r => r.status).sort(), [200, 410])
  await login(manager, 401)
  await post('staff/profile', {}, admin, 401)
  await login({ ...manager, password: body.password })
  assert.deepEqual(await post('forgot', { email }), { mailEnabled: false })
})

test('personal changes require the current password and support signing out all sessions', async t => {
  const { post, login, manager, admin } = await environment(t)
  const second = await login(manager)
  const password = secret()
  const change = { action: 'password', currentPassword: manager.password, password }
  await post('staff/account', { ...change, currentPassword: secret() }, admin, 400)
  const updated = await post('staff/account', { action: 'profile', currentPassword: manager.password, email }, admin)
  assert.equal(updated.email, email)
  assert.equal(updated.sessions.length, 2)
  assert.deepEqual(await post('staff/account', change, admin), { signedOut: true })
  for (const token of [admin, second]) await post('staff/profile', {}, token, 401)
  await login(manager, 401)
  const fresh = await login({ ...manager, password })
  await post('staff/account', { action: 'logoutAll' }, fresh)
  await post('staff/profile', {}, fresh, 401)
})

test('suspension protects active visits, blocks joins and access, and preserves closed receipts', async t => {
  const { post, save, login, product, admin, manager } = await environment(t)
  await save(product, { action: 'rename', companyId, label: 'Central' })
  assert.equal((await post('admin/settings', {}, admin)).company.label, 'Central')
  const key = secret()
  const ticket = await post('join', { key })
  await save(product, { action: 'suspend', companyId }, 409)
  await post('ticket/action', { key, action: 'leave' })
  await save(product, { action: 'suspend', companyId })
  await post('staff/profile', {}, admin, 401)
  await login(manager, 401)
  for (const path of ['join','queue','display']) await post(path, { key: secret() }, null, 404)
  assert.equal((await post('ticket', { key })).id, ticket.id)
  await save(product, { action: 'resume', companyId })
  await post('staff/profile', {}, admin, 401)
  await login(manager)
  await post('join', { key: secret() })
})

test('email recovery uses a trusted origin, a generic response and single-use links', async t => {
  const env = { QUEUE_MAIL_KEY: secret(), QUEUE_MAIL_FROM: 'queue@example.test' }
  assert.throws(() => loadConfig({ ...env, QUEUE_ORIGIN: 'http://example.test' }))
  const { mail } = loadConfig({ ...env, QUEUE_ORIGIN: 'https://example.test' })
  const messages = []
  const mailer = createMailer(mail, async (url, options) => {
    messages.push({ url, ...JSON.parse(options.body) })
    return new Response()
  })
  const repo = openRepository(':memory:')
  t.after(() => repo.close())
  const username = 'worker'
  repo.write(() => {
    importPilot(repo, { ...pilotConfig(), staff: [{ username, password: secret(), queues: ['main'] }] })
    repo.changeDetails(username, { email, fullName: '', employeeId: '' })
  })
  const auth = createStaffAuth(repo, { mailer })
  const route = createRouter(null, auth)
  const recovery = value => route('/api/forgot', { email: value, to: 'elsewhere@example.test' })
  const generic = { mailEnabled: true }
  assert.deepEqual(recovery('unknown@example.test'), generic)
  assert.deepEqual(auth.forgot(email.toUpperCase()), generic)
  assert.equal(messages.length, 1)
  assert.deepEqual(messages[0].to, [email])
  const token = messages[0].text.match(/https:\/\/example\.test\/setup#([a-f0-9]{64})/)[1]
  assert.equal(auth.setup(token, secret()).username, username)
  assert.equal(auth.setup(token, secret()), null)
  assert.deepEqual(recovery(email), generic)
  assert.deepEqual(messages[1].to, [email])
  repo.write(() => repo.setSuspended(companyId, true))
  assert.deepEqual(recovery(email), generic)
  repo.write(() => {
    repo.setSuspended(companyId, false)
    repo.changeAccess(username, true, false)
  })
  assert.deepEqual(recovery(email), generic)
  assert.throws(() => recovery(email.toUpperCase()), { status: 429, publicCode: 'RATE_LIMITED' })
  assert.equal(messages.length, 2)
  const unavailable = createMailer(mail, async () => { throw Error('offline') })
  assert.equal(await unavailable.deliver({ username, email }, secret(), false), 'failed')
})

test('product administrator setup stores the recovery email and delivers a private reset only there', async t => {
  const app = await fixture()
  t.after(() => app.close())
  const repo = openRepository(app.database)
  t.after(() => repo.close())
  const bootstrap = createBootstrap(repo, app.database)
  bootstrap.prepare('http://127.0.0.1:3000')
  const sent = []
  const auth = createStaffAuth(repo, { mailer: {
    enabled: true,
    deliver: (account, token, reset) => sent.push({ account, token, reset })
  } })
  const route = createRouter(null, auth, null, null, bootstrap)
  const token = new URL(readFileSync(app.database + '.admin-setup.txt', 'utf8').trim()).hash.slice(1)
  const username = 'owner'
  const body = { token, username, password: secret() }
  assert.throws(() => route('/api/admin/bootstrap', { ...body, email: 'invalid' }), { status: 400 })
  route('/api/admin/bootstrap', { ...body, email: ' Owner@Example.test ' })
  const email = 'owner@example.test'
  assert.deepEqual(route('/api/forgot', { email, to: 'elsewhere@example.test' }), { mailEnabled: true })
  assert.equal(sent.length, 1)
  assert.deepEqual(sent[0].account, { username, email })
  assert.equal(sent[0].reset, true)
  assert.equal(auth.setup(sent[0].token, secret()).role, 'product')
  assert.equal(auth.setup(sent[0].token, secret()), null)
})
