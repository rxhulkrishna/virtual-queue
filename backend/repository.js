import { mkdirSync, readFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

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

  write(() => {
    const version = get('PRAGMA user_version').user_version
    if (version > 1) throw Error('Database schema is newer than this server')
    if (version === 0) {
      db.exec(readFileSync(new URL('./migrations/001-tickets.sql', import.meta.url), 'utf8'))
      db.exec('PRAGMA user_version=1')
    }
  })

  const waiting = "SELECT id, source FROM tickets WHERE status='waiting' ORDER BY id"
  return {
    read, write,
    close: () => db.close(),
    current: () => get("SELECT max(id) AS id FROM tickets WHERE status='called'").id,
    count: () => get("SELECT count(*) AS n FROM tickets WHERE status='waiting'").n,
    ahead: id => get("SELECT count(*) AS n FROM tickets WHERE status='waiting' AND id<?", id).n,
    waiting: () => db.prepare(waiting).all(),
    first: () => get(waiting + ' LIMIT 1')?.id,
    status: id => get('SELECT status FROM tickets WHERE id=?', id)?.status,
    markCalled: id => db.prepare("UPDATE tickets SET status='called' WHERE id=?").run(id),
    find: (hash, source) => get('SELECT id,status FROM tickets WHERE request_hash=? AND source=?', hash, source),
    insert(hash, source) {
      db.prepare('INSERT INTO tickets(request_hash,source) VALUES (?,?) ON CONFLICT(request_hash) DO NOTHING')
        .run(hash, source)
    }
  }
}
