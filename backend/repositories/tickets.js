import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { migrate } from '../database/migrate.js'
import { settingsQueries } from './settings.js'
import { pilotQueries } from './pilot.js'
import { accountQueries } from './accounts.js'
import { insightQueries } from './insights.js'
import { identityQueries } from './identity.js'
import { platformQueries } from './platform.js'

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

  const changes = db.prepare('SELECT total_changes() AS local, data_version AS external FROM pragma_data_version')
  const live = db.prepare(`SELECT id, publicRevision, announcementRevision, ticketRevision, staffRevision, metricsRevision,
    CASE WHEN joinCodeExpiresAt > ? THEN joinCodeExpiresAt END AS codeExpiry,
    (SELECT min(returnBy) FROM tickets WHERE queueId=queues.id AND status='called' AND returnBy > ?) AS nextReturn,
    (SELECT min(c.resumeAt) FROM queue_counters qc JOIN counters c ON c.id=qc.counterId
      WHERE qc.queueId=queues.id AND qc.enabled=1 AND c.paused=1 AND c.resumeAt > ?) AS nextResume
    FROM queues WHERE id=? AND enabled=1 AND companyId IN (SELECT id FROM companies WHERE suspended=0)`)
  const waiting = `SELECT id,number,source,joinedAt,deferredAt FROM tickets
                   WHERE queueId=? AND status='waiting' ORDER BY position,id`
  const nextPosition = queue => get('SELECT coalesce(max(position),0)+1 AS next FROM tickets WHERE queueId=?', queue).next
  return {
    ...pilotQueries(db),
    ...settingsQueries(db),
    ...accountQueries(db),
    ...platformQueries(db),
    ...identityQueries(db),
    ...insightQueries(db),
    read, write,
    changes: () => changes.get(),
    liveState: (queue, now) => live.get(now, now, now, queue),
    now: () => get('SELECT unixepoch() AS now').now,
    close: () => db.close(),
    active: (queue, counter) => get("SELECT * FROM tickets WHERE queueId=? AND counterId=? AND status IN ('called','arrived')", queue, counter),
    calls: queue => all(`SELECT t.number AS id,c.slug AS counter,c.label FROM tickets t JOIN counters c ON c.id=t.counterId
                         WHERE t.queueId=? AND t.status IN ('called','arrived') ORDER BY c.id`, queue),
    announcements: (queue, now) => all(`SELECT a.eventId,t.number,c.label,a.kind,a.occurredAt AS at
      FROM display_announcements a JOIN tickets t ON t.id=a.ticketId JOIN counters c ON c.id=a.counterId
      WHERE a.queueId=? AND a.superseded=0 AND a.occurredAt>? AND t.status='called'
        AND t.counterId=a.counterId AND t.queueId=a.queueId
      ORDER BY a.eventId DESC LIMIT 64`, queue, now - 30).reverse(),
    announcementRequest: hash => get('SELECT queueId,counterId,ticketId FROM display_announcements WHERE keyHash=?', hash),
    announce(queue, counter, ticket, kind, now, requestHash = null) {
      const { announcementRevision } = get(`UPDATE queues SET announcementRevision=announcementRevision+1
        WHERE id=? RETURNING announcementRevision`, queue)
      run(`INSERT INTO display_announcements(queueId,eventId,ticketId,counterId,kind,occurredAt,keyHash)
        VALUES (?,?,?,?,?,?,?)`, queue, announcementRevision, ticket, counter, kind, now, requestHash)
    },
    hasUnresolved: queue => Boolean(get("SELECT 1 FROM tickets WHERE queueId=? AND status IN ('waiting','called','arrived') LIMIT 1", queue)),
    count: queue => get("SELECT count(*) AS n FROM tickets WHERE queueId=? AND status='waiting'", queue).n,
    ahead: (queue, position) => get("SELECT count(*) AS n FROM tickets WHERE queueId=? AND status='waiting' AND position<?", queue, position).n,
    waiting: queue => all(waiting, queue),
    first: queue => get(waiting + ' LIMIT 1', queue)?.id,
    visit: id => get('SELECT * FROM tickets WHERE id=?', id),
    find: hash => get('SELECT * FROM tickets WHERE request_hash=?', hash),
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
    insert(hash, source, queue, joinedAt) {
      const { number } = get('SELECT coalesce(max(number),0)+1 AS number FROM tickets WHERE queueId=?', queue)
      run('INSERT INTO tickets(request_hash,source,queueId,position,number,shareable,joinedAt,issuedPrefix) VALUES (?,?,?,?,?,1,?,(SELECT ticketPrefix FROM queues WHERE id=?))',
        hash, source, queue, nextPosition(queue), number, joinedAt, queue)
    },
    callRequest: hash => get('SELECT queueId,counterId,ticketId FROM call_requests WHERE keyHash=?', hash),
    recordCall: (hash, queue, counter, id) => run('INSERT INTO call_requests VALUES (?,?,?,?)', hash, queue, counter, id),
    transferRequest: hash => get(`SELECT ticketId,queueId,fromCounterId,toCounterId,username
      FROM ticket_transfers WHERE keyHash=?`, hash),
    transfer(id, queue, source, destination, hash, now, username) {
      run('UPDATE tickets SET counterId=? WHERE id=?', destination, id)
      run('UPDATE arrival_codes SET counterId=? WHERE ticketId=?', destination, id)
      run(`INSERT INTO ticket_transfers (keyHash,ticketId,queueId,fromCounterId,toCounterId,transferredAt,username)
           VALUES (?,?,?,?,?,?,?)`, hash, id, queue, source, destination, now, username)
    },
    arrivalByTicket: id => get('SELECT code,expiresAt,usedAt FROM arrival_codes WHERE ticketId=?', id),
    hasArrivalCode: code => Boolean(get('SELECT 1 FROM arrival_codes WHERE code=?', code)),
    arrivalByCode: (queue, code) => get(`SELECT t.id,t.number,t.queueId,t.status,t.recalledAt,t.counterId,a.expiresAt,a.usedAt
      FROM arrival_codes a JOIN tickets t ON t.id=a.ticketId AND t.counterId=a.counterId
      WHERE t.queueId=? AND a.code=?`, queue, code),
    issueArrival: (id, counter, code, expires) => run(`INSERT INTO arrival_codes VALUES (?,?,?,?,NULL)
      ON CONFLICT(ticketId) DO UPDATE SET code=excluded.code,expiresAt=excluded.expiresAt,usedAt=NULL`, id, counter, code, expires),
    consumeArrival: (id, now) => run('UPDATE arrival_codes SET usedAt=? WHERE ticketId=? AND usedAt IS NULL', now, id),
    purgeArrival: now => run(`DELETE FROM arrival_codes WHERE expiresAt<=?
      AND NOT EXISTS (SELECT 1 FROM tickets WHERE id=arrival_codes.ticketId AND status='called')`, now)
  }
}
