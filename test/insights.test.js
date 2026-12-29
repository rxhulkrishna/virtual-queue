import assert from 'node:assert/strict'
import test from 'node:test'
import { reporting, secret } from './report-fixture.js'

test('role-specific help, scoped reports, independent live totals and service estimates', async t => {
  const app = await reporting()
  t.after(app.close)
  const { post, admin, staff, owner, seed, now, url } = app
  const insights = 'admin/insights'
  await post('staff/help', {}, null, 401)
  await post('staff/help', {}, owner, 403)
  assert.equal((await fetch(url + '/backend/services/manual.js')).status, 404)
  for (const token of [admin, staff]) {
    const { articles } = await post('staff/help', {}, token)
    assert.ok(articles.some(a => a.id === 'arrival'))
    assert.equal(articles.some(a => a.id === 'reports'), token === admin)
  }
  await post(insights, {}, staff, 403)
  await post(insights, { companyId: 'south' }, admin, 403)
  await post(insights, { start: 0, end: 367 * 86400 }, admin, 400)
  const query = { start: now - 86400, end: now + 60 }
  const queue = 'sales'
  const display = () => post('display', { queue })
  seed(4)
  assert.equal((await display()).estimatedWait, null)
  seed(1, 5)
  assert.deepEqual((await display()).estimatedWait, { low: 0, high: 1 })
  await post('join', { queue, key: secret() })
  assert.deepEqual((await display()).estimatedWait, { low: 3, high: 4 })
  const ticket = { queue, key: secret() }
  await post('join', ticket)
  assert.deepEqual((await post('ticket', ticket)).estimatedWait, { low: 3, high: 4 })
  const { totals, queues, series } = await post(insights, query, admin)
  assert.equal(totals.counters, 1)
  assert.equal(totals.staff, 1)
  assert.equal(totals.waiting, 2)
  assert.equal(totals.completed, 5)
  assert.equal(totals.issued, 7)
  assert.equal(totals.walkIns, 5)
  assert.equal(totals.avgWait, 120)
  assert.equal(totals.avgService, 180)
  assert.equal(queues.length, 2)
  assert.equal(series.reduce((sum, row) => sum + row.completed, 0), 5)
  const historic = await post(insights, { start: now - 1200, end: now - 600, queue }, admin)
  assert.equal(historic.totals.completed, 1)
  assert.equal(historic.totals.waiting, 2)
  assert.deepEqual((await post(insights, { queue: 'other' }, admin)).queues, [])
  const overview = await post(insights, query, owner)
  assert.equal(overview.companies.length, 2)
  assert.deepEqual(overview.queues, [])
  assert.deepEqual(overview.counters, [])
})

test('company names stay scoped across public, private and staff views without theme settings', async t => {
  const app = await reporting()
  t.after(app.close)
  const { post, admin, staff } = app
  const { revision } = await post('admin/settings', {}, admin)
  const value = { id: 'north', label: 'North office' }
  const change = { revision, action: 'company', value }
  for (let i = 0; i < 2; i++) {
    assert.deepEqual((await post('admin/settings', change, admin)).company, value)
  }
  const queue = 'sales'
  const ticket = { queue, key: secret() }
  await post('join', ticket)
  for (const view of [await post('display', { queue }), await post('ticket', ticket), await post('staff/queue', { queue }, staff)]) {
    assert.equal(view.companyName, value.label)
    assert.ok(!('branding' in view))
  }
  assert.equal((await post('display', { queue: 'other' })).companyName, 'south')
  await post('admin/branding', { queue }, admin, 404)
})
