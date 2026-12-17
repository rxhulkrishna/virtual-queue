import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { migrate } from '../database/migrate.js'
import { companyQueries } from './company.js'
import { pilotQueries } from './pilot.js'
import { pushQueries } from './push.js'

export function openRepository(file) {
  mkdirSync(dirname(file), { recursive: true })
  const db = new DatabaseSync(file)
  db.exec('PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON')
  const get = (sql, ...args) => db.prepare(sql).get(...args)
  const run = (sql, ...args) => db.prepare(sql).run(...args)
  const all = (sql, ...args) => db.prepare(sql).all(...args)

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

  const waiting = `SELECT id,number,source,CASE WHEN source='walk-in' THEN trackingVersion END AS trackingVersion
                   FROM tickets WHERE queueId=? AND status='waiting' ORDER BY position,id`
  const nextPosition = queue => get('SELECT coalesce(max(position),0)+1 AS next FROM tickets WHERE queueId=?', queue).next
  return {
    ...companyQueries(db),
    ...pilotQueries(db),
    ...pushQueries(db),
    read, write,
    now: () => get('SELECT unixepoch() AS now').now,
    close: () => db.close(),
    active: (queue, counter) => get("SELECT * FROM tickets WHERE queueId=? AND counterId=? AND status IN ('called','arrived')", queue, counter),
    hasUnresolved: queue => Boolean(get("SELECT 1 FROM tickets WHERE queueId=? AND status IN ('waiting','called','arrived') LIMIT 1", queue)),
    calls: queue => all(`SELECT t.number AS id,c.slug AS counter,c.label FROM tickets t JOIN counters c ON c.id=t.counterId
                         WHERE t.queueId=? AND t.status IN ('called','arrived') ORDER BY c.id`, queue),
    count: queue => get("SELECT count(*) AS n FROM tickets WHERE queueId=? AND status='waiting'", queue).n,
    ahead: (queue, position) => get("SELECT count(*) AS n FROM tickets WHERE queueId=? AND status='waiting' AND position<?", queue, position).n,
    waiting: queue => all(waiting, queue),
    first: queue => get(waiting + ' LIMIT 1', queue)?.id,
    visit: id => get('SELECT * FROM tickets WHERE id=?', id),
    find: hash => get('SELECT * FROM tickets WHERE request_hash=?', hash),
    findTracking: hash => get(`SELECT * FROM tickets WHERE request_hash=? AND trackingVersion=0
      UNION ALL SELECT t.* FROM walk_in_tracking_keys k JOIN tickets t ON t.id=k.ticketId
      WHERE k.keyHash=? AND k.version=t.trackingVersion`, hash, hash),
    trackingKey: hash => get('SELECT ticketId,version FROM walk_in_tracking_keys WHERE keyHash=?', hash),
    replaceTrackingKey(id, hash, version, now, operator) {
      run('INSERT INTO walk_in_tracking_keys VALUES (?,?,?,?,?)', hash, id, version, now, operator)
      run('UPDATE tickets SET trackingVersion=?,shareable=1 WHERE id=?', version, id)
    },
    updateIntake(queue, state, capacity, message) {
      run(`UPDATE queues SET intakeState=?,waitingCapacity=?,intakeMessage=?,intakeRevision=intakeRevision+1
           WHERE id=?`, state, capacity, message, queue)
      if (state === 'ended') run('UPDATE queues SET joinCodeHash=NULL,joinCodeExpiresAt=NULL WHERE id=?', queue)
    },
    markCalled: (id, counter, now, deadline) =>
      run("UPDATE tickets SET status='called',counterId=?,calledAt=?,returnBy=? WHERE id=?", counter, now, deadline, id),
    recall: (id, now, deadline) => run('UPDATE tickets SET recalledAt=?,returnBy=? WHERE id=?', now, deadline, id),
    arrive: (id, now) => run("UPDATE tickets SET status='arrived',arrivedAt=? WHERE id=?", now, id),
    resolve: (id, status, now) => run('UPDATE tickets SET status=?,resolvedAt=? WHERE id=?', status, now, id),
    defer: (id, queue, now) => run('UPDATE tickets SET position=?,deferredAt=? WHERE id=?', nextPosition(queue), now, id),
    insert(hash, source, queue) {
      const { number } = get('SELECT coalesce(max(number),0)+1 AS number FROM tickets WHERE queueId=?', queue)
      run('INSERT INTO tickets(request_hash,source,queueId,position,number,shareable) VALUES (?,?,?,?,?,1)',
        hash, source, queue, nextPosition(queue), number)
    },
    callRequest: hash => get('SELECT queueId,counterId,ticketId FROM call_requests WHERE keyHash=?', hash),
    recordCall: (hash, queue, counter, id) => run('INSERT INTO call_requests VALUES (?,?,?,?)', hash, queue, counter, id),
    transferRequest: hash => get('SELECT * FROM visit_transfers WHERE requestHash=?', hash),
    recordTransfer(hash, id, queue, from, to, now, operator) {
      run('INSERT INTO visit_transfers VALUES (?,?,?,?,?,?,?)', hash, id, queue, from, to, now, operator)
    },
    transferVisit: (id, counter, deadline) => run('UPDATE tickets SET counterId=?,returnBy=? WHERE id=?', counter, deadline, id),
    arrivalByTicket: id => get('SELECT code,expiresAt,usedAt FROM arrival_codes WHERE ticketId=?', id),
    hasArrivalCode: code => Boolean(get('SELECT 1 FROM arrival_codes WHERE code=?', code)),
    arrivalByCode: (counter, code) => get('SELECT * FROM arrival_codes WHERE counterId=? AND code=?', counter, code),
    issueArrival: (id, counter, code, expires) => run(`INSERT INTO arrival_codes VALUES (?,?,?,?,NULL)
      ON CONFLICT(ticketId) DO UPDATE SET counterId=excluded.counterId,code=excluded.code,
        expiresAt=excluded.expiresAt,usedAt=NULL`, id, counter, code, expires),
    consumeArrival: (id, now) => run('UPDATE arrival_codes SET usedAt=? WHERE ticketId=? AND usedAt IS NULL', now, id),
    purgeArrival: now => run('DELETE FROM arrival_codes WHERE expiresAt<=?', now)
  }
}
