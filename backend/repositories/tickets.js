import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { migrate } from '../database/migrate.js'

export function openRepository(file) {
  mkdirSync(dirname(file), { recursive: true })
  const db = new DatabaseSync(file)
  db.exec('PRAGMA busy_timeout=5000')
  const get = (sql, ...args) => db.prepare(sql).get(...args)

  // SQLite transactions must finish synchronously on this connection.
  function transaction(mode, operation) {
    db.exec(mode)
    try {
      const result = operation()
      db.exec('COMMIT')
      return result
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }
  const read = operation => transaction('BEGIN', operation)
  const write = operation => transaction('BEGIN IMMEDIATE', operation)

  try {
    write(() => migrate(db))
  } catch (error) {
    db.close()
    throw error
  }

  const waiting = "SELECT id, source FROM tickets WHERE status='waiting' ORDER BY id"
  const visitFields = 'id, source, status, calledAt, returnBy, recalledAt, arrivedAt, resolvedAt'
  return {
    read, write,
    now: () => get('SELECT unixepoch() AS now').now,
    close: () => db.close(),
    active: () => get("SELECT " + visitFields + " FROM tickets WHERE status IN ('called','arrived')"),
    count: () => get("SELECT count(*) AS n FROM tickets WHERE status='waiting'").n,
    ahead: id => get("SELECT count(*) AS n FROM tickets WHERE status='waiting' AND id<?", id).n,
    waiting: () => db.prepare(waiting).all(),
    first: () => get(waiting + ' LIMIT 1')?.id,
    visit: id => get('SELECT ' + visitFields + ' FROM tickets WHERE id=?', id),
    markCalled(id, now, deadline) {
      db.prepare("UPDATE tickets SET status='called', calledAt=?, returnBy=? WHERE id=?").run(now, deadline, id)
    },
    recall(id, now, deadline) {
      db.prepare('UPDATE tickets SET recalledAt=?, returnBy=? WHERE id=?').run(now, deadline, id)
    },
    arrive(id, now) {
      db.prepare("UPDATE tickets SET status='arrived', arrivedAt=? WHERE id=?").run(now, id)
    },
    resolve(id, status, now) {
      db.prepare('UPDATE tickets SET status=?, resolvedAt=? WHERE id=?').run(status, now, id)
    },
    find: (hash, source) => get('SELECT ' + visitFields + ' FROM tickets WHERE request_hash=? AND source=?', hash, source),
    insert(hash, source) {
      db.prepare('INSERT INTO tickets(request_hash,source) VALUES (?,?) ON CONFLICT(request_hash) DO NOTHING')
        .run(hash, source)
    }
  }
}
