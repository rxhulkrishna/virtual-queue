import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import { openRepository } from '../backend/repositories/tickets.js'
import { schemaVersion } from '../backend/database/migrate.js'
import { createQueue } from '../backend/services/queue.js'

for (const version of [0, 1]) {
  test('upgrade schema version ' + version + ' without losing tickets or retry keys', t => {
    const dir = mkdtempSync(tmpdir() + '/queue-migration-')
    const file = dir + '/legacy.sqlite'
    t.after(() => rmSync(dir, { recursive: true }))
    const waitingKey = randomBytes(32).toString('hex')
    const calledKey = randomBytes(32).toString('hex')
    const hash = key => createHash('sha256').update(key).digest('hex')
    const legacy = new DatabaseSync(file)
    legacy.exec(`
      ${readFileSync(new URL('../backend/database/migrations/001-tickets.sql', import.meta.url), 'utf8')}
      PRAGMA user_version = ${version};
      INSERT INTO tickets VALUES (1, 'synthetic', 'walk-in', 'called');
    `)
    const insert = legacy.prepare("INSERT INTO tickets(request_hash, source, status) VALUES (?, 'visitor', ?)")
    insert.run(hash(calledKey), 'called')
    insert.run(hash(waitingKey), 'waiting')
    legacy.close()

    const repo = openRepository(file)
    try {
      const queue = createQueue(repo)
      const { id, status, current, ahead } = queue.recover(waitingKey)
      assert.deepEqual({ id, status, current, ahead }, { id: 3, status: 'waiting', current: null, ahead: 0 })
      assert.equal(queue.recover(calledKey).status, 'closed')
      assert.deepEqual(queue.call(2), { id: 2, number: 2 })
      assert.equal(queue.dashboard().active, null)
      assert.equal(queue.join(waitingKey).id, 3)
      assert.equal(queue.walkIn(randomBytes(32).toString('hex')).id, 4)
    } finally {
      repo.close()
    }
    const check = new DatabaseSync(file)
    assert.equal(check.prepare('PRAGMA user_version').get().user_version, schemaVersion)
    assert.equal(check.prepare('SELECT status FROM tickets WHERE id=1').get().status, 'closed')
    check.close()
  })
}

test('upgrade schema version 2 with a live counter and private ticket', t => {
  const dir = mkdtempSync(tmpdir() + '/queue-pilot-migration-')
  t.after(() => rmSync(dir, { recursive: true }))
  const file = dir + '/legacy.sqlite'
  const key = randomBytes(32).toString('hex')
  const hash = createHash('sha256').update(key).digest('hex')
  const legacy = new DatabaseSync(file)
  try {
    for (const name of ['001-tickets.sql', '002-ticket-lifecycle.sql']) {
      legacy.exec(readFileSync(new URL('../backend/database/migrations/' + name, import.meta.url), 'utf8'))
    }
    legacy.exec('PRAGMA user_version=2')
    legacy.prepare(`INSERT INTO tickets (id,request_hash,source,status,calledAt,returnBy)
      VALUES (1,?,'visitor','called',unixepoch(),unixepoch()+180)`).run(hash)
  } finally { legacy.close() }

  const repo = openRepository(file)
  try {
    const queue = createQueue(repo)
    const migrated = queue.recover(key)
    assert.equal(migrated.status, 'called')
    assert.equal(migrated.counter, 'counter-1')
    assert.equal(queue.dashboard('main', 'counter-2').active, null)
    queue.transition(1, 'arrive')
    queue.transition(1, 'completed')
    assert.equal(queue.recover(key).status, 'completed')
  } finally { repo.close() }
})

test('upgrade schema version 3 while keeping walk-in tracking and intake open', t => {
  const dir = mkdtempSync(tmpdir() + '/queue-operations-migration-')
  t.after(() => rmSync(dir, { recursive: true }))
  const file = dir + '/legacy.sqlite'
  const key = randomBytes(32).toString('hex')
  const hash = createHash('sha256').update(key).digest('hex')
  const legacy = new DatabaseSync(file)
  try {
    for (const name of ['001-tickets.sql', '002-ticket-lifecycle.sql', '003-pilot-queues.sql']) {
      legacy.exec(readFileSync(new URL('../backend/database/migrations/' + name, import.meta.url), 'utf8'))
    }
    legacy.exec('PRAGMA user_version=3')
    legacy.prepare(`INSERT INTO tickets (request_hash,source,queueId,position,number,shareable)
      VALUES (?,'walk-in','main',1,1,1)`).run(hash)
  } finally { legacy.close() }

  const repo = openRepository(file)
  try {
    const queue = createQueue(repo)
    const ticket = queue.recover(key)
    assert.equal(ticket.status, 'waiting')
    assert.equal(queue.dashboard().waiting[0].trackingVersion, 0)
    assert.deepEqual(queue.display().intake, { state: 'open', capacity: null, full: false, message: '', revision: 0 })
    const replacement = randomBytes(32).toString('hex')
    assert.equal(queue.reissueWalkIn(ticket.id, replacement, 0, 'main', 'migration-test').id, ticket.id)
    assert.deepEqual(queue.recover(replacement), ticket)
  } finally { repo.close() }
})
