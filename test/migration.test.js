import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import { openRepository } from '../backend/repositories/tickets.js'
import { createQueue } from '../backend/services/queue.js'

test('upgrade the original unversioned queue without losing tickets or retry keys', t => {
  const dir = mkdtempSync(tmpdir() + '/queue-migration-')
  const file = dir + '/legacy.sqlite'
  t.after(() => rmSync(dir, { recursive: true }))
  const key = randomBytes(32).toString('hex')
  const hash = createHash('sha256').update(key).digest('hex')
  const legacy = new DatabaseSync(file)
  legacy.exec(`
    CREATE TABLE tickets (
      id INTEGER PRIMARY KEY,
      request_hash TEXT UNIQUE NOT NULL,
      source TEXT NOT NULL CHECK(source IN ('visitor','walk-in')),
      status TEXT NOT NULL DEFAULT 'waiting' CHECK(status IN ('waiting','called'))
    );
    CREATE INDEX line ON tickets(status, id);
    INSERT INTO tickets VALUES (1, 'synthetic', 'walk-in', 'called');
  `)
  legacy.prepare("INSERT INTO tickets(request_hash, source) VALUES (?, 'visitor')").run(hash)
  legacy.close()

  const repo = openRepository(file)
  try {
    const queue = createQueue(repo)
    assert.deepEqual(queue.recover(key), { id: 2, status: 'waiting', current: 1, ahead: 0 })
    assert.equal(queue.join(key).id, 2)
    assert.equal(queue.walkIn(randomBytes(32).toString('hex')).id, 3)
  } finally {
    repo.close()
  }
  const check = new DatabaseSync(file)
  assert.equal(check.prepare('PRAGMA user_version').get().user_version, 1)
  check.close()
})
