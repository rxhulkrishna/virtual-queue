import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openRepository } from '../backend/repositories/tickets.js'
import { createQueue, TicketExpired, TicketUnavailable } from '../backend/services/queue.js'
import { fixture } from './fixture.js'

test('two servers share FIFO, retry keys, access limits and durable state', async t => {
  const f = await fixture()
  t.after(() => f.close())
  let urls = await Promise.all([f.start(), f.start()])
  const request = (path, body, staff, i) => fetch(urls[i%urls.length] + '/api/' + path, {
    method:'POST', headers:{'Content-Type':'application/json', ...(staff && {Authorization:'Bearer '+f.key})},
    body:JSON.stringify(body)
  })
  const post = async (path, body={}, staff=false, i=0, status=200) => {
    const response = await request(path, body, staff, i)
    assert.equal(response.status, status)
    return response.json()
  }
  const race = fn => Promise.all(Array.from({length:12}, (_, i) => fn(i)))
  const visitor = {key:randomBytes(32).toString('hex')}
  const walk = {key:randomBytes(32).toString('hex')}
  for (const path of ['staff/queue','staff/walk-in','staff/call','staff/visit']) await post(path, {}, false, 0, 401)
  const joins = await race(i => post('join', visitor, false, i))
  assert.ok(joins.every(r => r.id === 1))
  const walks = await race(i => post('staff/walk-in', walk, true, i))
  assert.ok(walks.every(r => r.id === 2))
  assert.equal((await post('ticket', walk)).id, 2)
  await post('ticket', {key:'a'.repeat(64)}, false, 0, 404)
  await post('staff/call', {head:2}, true, 0, 409)
  const [calls] = await Promise.all([
    race(i => post('staff/call', {head:1}, true, i)),
    post('staff/call', {head:2}, true, 1, 409)
  ])
  assert.ok(calls.every(r => r.id === 1))
  assert.deepEqual(await post('queue'), {count:1,current:1})
  await f.stop()
  urls = [await f.start()]
  const ticket = await post('ticket', {...visitor,id:2})
  assert.equal(ticket.id, 1)
  assert.equal(ticket.status, 'called')
  assert.ok(ticket.returnBy > 0)
  await post('staff/call', {head:2}, true, 0, 409)
  const visit = (id, action, status=200) => post('staff/visit', { id, action }, true, 0, status)
  await visit(1, 'missed', 409)
  const makeDeadlinePast = id => {
    const db = new DatabaseSync(f.database)
    try { db.prepare('UPDATE tickets SET returnBy=unixepoch()-1 WHERE id=?').run(id) }
    finally { db.close() }
  }
  makeDeadlinePast(1)
  await visit(1, 'recall')
  const recalled = await post('ticket', visitor)
  assert.ok(recalled.returnBy >= ticket.returnBy)
  await visit(1, 'recall')
  assert.equal((await post('ticket', visitor)).returnBy, recalled.returnBy)
  await Promise.all([visit(1, 'arrive'), visit(1, 'arrive')])
  await visit(1, 'completed')
  await post('staff/call', {head:2}, true)
  await visit(1, 'completed')
  await post('staff/call', {head:1}, true)
  assert.equal((await post('ticket', visitor)).status, 'completed')
  assert.deepEqual(await post('queue'), {count:0,current:2})

  makeDeadlinePast(2)
  urls.push(await f.start())
  const outcomes = await Promise.all(['arrive', 'missed'].map((action, i) =>
    request('staff/visit', {id:2, action}, true, i)))
  assert.deepEqual(outcomes.map(r => r.status).sort(), [200,409])
  await f.stop()
  urls = [await f.start()]
  const desk = await post('staff/queue', {}, true)
  assert.equal(desk.active?.status ?? null, outcomes[0].ok ? 'arrived' : null)
  if (outcomes[0].ok) await visit(2, 'cancelled')
  else await visit(2, 'missed')
  assert.deepEqual(await post('queue'), {count:0,current:null})

  const db = new DatabaseSync(f.database)
  try { db.exec('UPDATE tickets SET resolvedAt=unixepoch()-86401 WHERE id=1') }
  finally { db.close() }
  await post('ticket', visitor, false, 0, 410)
  await post('join', visitor, false, 0, 410)
  assert.deepEqual(await post('queue'), {count:0,current:null})
})

test('a retired queue still honors private receipts until expiry', t => {
  const dir = mkdtempSync(join(tmpdir(), 'retired-queue-'))
  const database = join(dir, 'queue.sqlite')
  t.after(() => rmSync(dir, { recursive: true }))
  const key = randomBytes(32).toString('hex')
  const first = openRepository(database)
  let receipt
  try {
    const queue = createQueue(first)
    const { id } = queue.join(key)
    queue.call(id)
    queue.transition(id, 'arrive')
    queue.transition(id, 'completed')
    receipt = queue.recover(key)
  } finally { first.close() }

  const reopened = openRepository(database)
  try {
    // Remove the demo queue while keeping another queue available.
    reopened.write(() => reopened.provision([{
      id: 'annex', company: 'demo-company', location: 'annex', locationLabel: 'Annex', label: 'Annex service',
      counters: [{ id: 'counter-1', label: 'Counter 1' }]
    }]))
    const queue = createQueue(reopened)
    assert.equal(receipt.status, 'completed')
    assert.deepEqual(queue.recover(key), receipt)
    assert.deepEqual(queue.join(key), receipt)
    assert.throws(() => queue.display(), TicketUnavailable)
    assert.throws(() => queue.join(randomBytes(32).toString('hex')), TicketUnavailable)
    assert.throws(() => queue.recover(randomBytes(32).toString('hex')), TicketUnavailable)

    const db = new DatabaseSync(database)
    try { db.prepare('UPDATE tickets SET resolvedAt=unixepoch()-86400 WHERE id=?').run(receipt.id) }
    finally { db.close() }
    assert.throws(() => queue.recover(key), TicketExpired)
    assert.throws(() => queue.join(key), TicketExpired)
  } finally { reopened.close() }
})
