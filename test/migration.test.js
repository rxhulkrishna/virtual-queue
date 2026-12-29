import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import { openRepository } from '../backend/repositories/tickets.js'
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
    assert.equal(check.prepare('PRAGMA user_version').get().user_version, 12)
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

test('version 3 upgrade preserves undated tickets and only timestamps new joins', t => {
  const dir = mkdtempSync(tmpdir() + '/queue-times-')
  t.after(() => rmSync(dir, { recursive: true }))
  const file = dir + '/legacy.sqlite'
  const key = randomBytes(32).toString('hex')
  const legacy = new DatabaseSync(file)
  try {
    for (const name of ['001-tickets.sql', '002-ticket-lifecycle.sql', '003-pilot-queues.sql']) {
      legacy.exec(readFileSync(new URL('../backend/database/migrations/' + name, import.meta.url), 'utf8'))
    }
    legacy.exec('PRAGMA user_version=3')
    legacy.prepare(`INSERT INTO tickets (request_hash,source,queueId,position,number,shareable,deferredAt)
      VALUES (?,'walk-in','main',1,1,1,unixepoch())`).run(createHash('sha256').update(key).digest('hex'))
  } finally { legacy.close() }

  const repo = openRepository(file)
  try {
    const queue = createQueue(repo)
    assert.equal(queue.walkIn(key).id, 1)
    assert.equal(queue.recover(key).status, 'waiting')
    const start = repo.now()
    queue.walkIn(randomBytes(32).toString('hex'))
    const [old, fresh] = queue.dashboard().waiting
    assert.deepEqual(old, { id: 1, number: 1, source: 'walk-in', joinedAt: null, canDefer: false })
    assert.ok(fresh.joinedAt >= start && fresh.joinedAt <= repo.now())
    assert.equal(fresh.canDefer, true)
    assert.equal(queue.metrics('main', start, repo.now() + 1).walkIns, 1)
  } finally { repo.close() }
})

test('version 4 upgrade preserves an active visit, its QR deadline and retry history', t => {
  const dir = mkdtempSync(tmpdir() + '/queue-transfers-')
  t.after(() => rmSync(dir, { recursive: true }))
  const file = dir + '/legacy.sqlite'
  const key = randomBytes(32).toString('hex')
  const legacy = new DatabaseSync(file)
  const code = '12345678'
  const deadline = Math.floor(Date.now() / 1000) + 180
  try {
    for (const name of ['001-tickets.sql', '002-ticket-lifecycle.sql', '003-pilot-queues.sql', '004-ticket-join-time.sql']) {
      legacy.exec(readFileSync(new URL('../backend/database/migrations/' + name, import.meta.url), 'utf8'))
    }
    legacy.exec('PRAGMA user_version=4')
    legacy.prepare(`INSERT INTO tickets (id,request_hash,source,status,calledAt,returnBy,queueId,counterId,position,number,shareable,joinedAt)
      VALUES (1,?,'visitor','called',unixepoch(),?,'main',1,1,1,1,unixepoch())`).run(createHash('sha256').update(key).digest('hex'), deadline)
    legacy.prepare('INSERT INTO arrival_codes VALUES (1,1,?,?,NULL)').run(code, deadline)
    legacy.exec("INSERT INTO call_requests VALUES ('synthetic','main',1,1)")
  } finally { legacy.close() }

  const repo = openRepository(file)
  try {
    const queue = createQueue(repo)
    assert.equal(queue.recover(key).counter, 'counter-1')
    queue.transfer(1, 'main', 'counter-1', 'counter-2', randomBytes(32).toString('hex'))
    const moved = queue.recover(key)
    assert.equal(moved.counter, 'counter-2')
    assert.equal(moved.returnBy, deadline)
    assert.equal(moved.arrivalCode, code)
    assert.equal(repo.callRequest('synthetic').ticketId, 1)
    queue.checkIn(code, 'main', 'counter-2')
  } finally { repo.close() }
})

test('version 5 upgrade retains transfers and opens intake without a limit', t => {
  const dir = mkdtempSync(tmpdir() + '/queue-intake-')
  t.after(() => rmSync(dir, { recursive: true }))
  const file = dir + '/legacy.sqlite'
  const legacy = new DatabaseSync(file)
  try {
    for (const name of ['001-tickets.sql', '002-ticket-lifecycle.sql', '003-pilot-queues.sql',
      '004-ticket-join-time.sql', '005-ticket-transfers.sql']) {
      legacy.exec(readFileSync(new URL('../backend/database/migrations/' + name, import.meta.url), 'utf8'))
    }
    legacy.exec(`PRAGMA user_version=5;
      INSERT INTO tickets (request_hash,source,status,queueId,counterId,position,number,calledAt,arrivedAt)
      VALUES ('synthetic','walk-in','arrived','main',2,1,1,unixepoch(),unixepoch());
      INSERT INTO ticket_transfers (keyHash,ticketId,queueId,fromCounterId,toCounterId,transferredAt)
      VALUES ('synthetic',1,'main',1,2,unixepoch());`)
  } finally { legacy.close() }

  const repo = openRepository(file)
  try {
    const queue = createQueue(repo)
    assert.deepEqual(queue.display().intake, { state: 'open', capacity: null, message: '', full: false, revision: 0 })
    assert.equal(repo.transferRequest('synthetic').toCounterId, 2)
    assert.equal(queue.dashboard('main', 'counter-2').active.status, 'arrived')
    queue.changeIntake('main', { action: 'close', revision: 0 })
    queue.transition(1, 'completed', 'main', 'counter-2')
    assert.equal(queue.changeIntake('main', { action: 'end', revision: 1 }).intake.state, 'ended')
  } finally { repo.close() }
})

test('version 6 upgrade keeps paused intake and invalidates waiting rows only on committed changes', t => {
  const dir = mkdtempSync(tmpdir() + '/queue-revisions-')
  t.after(() => rmSync(dir, { recursive: true }))
  const file = dir + '/legacy.sqlite'
  const legacy = new DatabaseSync(file)
  try {
    for (const name of ['001-tickets.sql', '002-ticket-lifecycle.sql', '003-pilot-queues.sql',
      '004-ticket-join-time.sql', '005-ticket-transfers.sql', '006-queue-intake.sql']) {
      legacy.exec(readFileSync(new URL('../backend/database/migrations/' + name, import.meta.url), 'utf8'))
    }
    legacy.exec(`PRAGMA user_version=6;
      UPDATE queues SET paused=1, waitingCapacity=8, intakeRevision=3;
      INSERT INTO tickets (request_hash,source,queueId,position,number) VALUES ('synthetic','visitor','main',1,1);`)
  } finally { legacy.close() }
  const repo = openRepository(file)
  try {
    const queue = createQueue(repo)
    const before = queue.dashboard()
    assert.equal(before.paused, true)
    assert.equal(before.intake.capacity, 8)
    assert.equal(before.intake.revision, 3)
    assert.equal(before.waiting.length, 1)
    assert.throws(() => repo.write(() => {
      repo.defer(1, 'main', repo.now())
      throw Error('rollback')
    }), /rollback/)
    assert.equal(queue.dashboard().waitingVersion, before.waitingVersion)
    queue.transition(1, 'defer')
    assert.notEqual(queue.dashboard().waitingVersion, before.waitingVersion)
  } finally { repo.close() }
})

test('version 7 upgrade preserves a paused counter and queue settings', t => {
  const dir = mkdtempSync(tmpdir() + '/queue-operations-')
  t.after(() => rmSync(dir, { recursive: true }))
  const file = dir + '/legacy.sqlite'
  const legacy = new DatabaseSync(file)
  try {
    for (const name of ['001-tickets.sql', '002-ticket-lifecycle.sql', '003-pilot-queues.sql',
      '004-ticket-join-time.sql', '005-ticket-transfers.sql', '006-queue-intake.sql', '007-live-revisions.sql']) {
      legacy.exec(readFileSync(new URL('../backend/database/migrations/' + name, import.meta.url), 'utf8'))
    }
    legacy.exec(`PRAGMA user_version=7;
      UPDATE counters SET paused=1 WHERE id=1;
      UPDATE queues SET waitingCapacity=3;
      INSERT INTO tickets (request_hash,source,queueId,position,number) VALUES ('synthetic','walk-in','main',1,1);`)
  } finally { legacy.close() }
  const repo = openRepository(file)
  try {
    const queue = createQueue(repo, 200)
    const desk = queue.dashboard()
    assert.equal(desk.counters[0].paused, true)
    assert.equal(desk.availability.available, 1)
    assert.equal(desk.waiting.length, 1)
    assert.equal(desk.returnSeconds, 200)
    assert.equal(desk.intake.capacity, 3)
    queue.pause('main', 'counter-2', true)
    assert.equal(queue.display().availability.blocked, true)
  } finally { repo.close() }
})

test('version 8 upgrade keeps the active visit silent until staff request an announcement', t => {
  const dir = mkdtempSync(tmpdir() + '/queue-announcements-')
  t.after(() => rmSync(dir, { recursive: true }))
  const file = dir + '/legacy.sqlite'
  const legacy = new DatabaseSync(file)
  try {
    for (const name of ['001-tickets.sql', '002-ticket-lifecycle.sql', '003-pilot-queues.sql',
      '004-ticket-join-time.sql', '005-ticket-transfers.sql', '006-queue-intake.sql', '007-live-revisions.sql',
      '008-counter-operations.sql']) {
      legacy.exec(readFileSync(new URL('../backend/database/migrations/' + name, import.meta.url), 'utf8'))
    }
    legacy.exec(`PRAGMA user_version=8;
      INSERT INTO tickets (request_hash,source,queueId,position,number,status,counterId,calledAt,returnBy)
      VALUES ('synthetic','walk-in','main',1,42,'called',1,unixepoch(),unixepoch()+180);`)
  } finally { legacy.close() }
  const repo = openRepository(file)
  try {
    const queue = createQueue(repo)
    assert.deepEqual(queue.display().announcements, [])
    assert.equal(queue.dashboard().active.number, 42)
    queue.announce(1, 'main', 'counter-1', randomBytes(32).toString('hex'))
    assert.equal(queue.display().announcements[0].number, 42)
  } finally { repo.close() }
})
