export function pilotQueries(db) {
  const get = (sql, ...params) => db.prepare(sql).get(...params)
  const all = (sql, ...params) => db.prepare(sql).all(...params)
  const run = (sql, ...params) => db.prepare(sql).run(...params)

  let nextCleanup = 0

  return {
    provision(queues) {
      run('UPDATE queues SET enabled=0')
      run('UPDATE queue_counters SET enabled=0')
      for (const queue of queues) {
        run('INSERT OR IGNORE INTO companies(id,label) VALUES (?,?)', queue.company, queue.company)
        run(`INSERT INTO locations VALUES (?,?,?)
             ON CONFLICT(companyId,id) DO UPDATE SET label=excluded.label`,
        queue.company, queue.location, queue.locationLabel)
        const existing = get('SELECT companyId,locationId FROM queues WHERE id=?', queue.id)
        if (existing && (existing.companyId !== queue.company || existing.locationId !== queue.location)) {
          throw Error('An existing queue ID cannot move to a different company or location')
        }
        run(`INSERT INTO queues(id,companyId,locationId,label,joinCodeRequired,allowJoinWhilePaused,returnSeconds,ticketPrefix)
             VALUES (?,?,?,?,?,?,?,?)
             ON CONFLICT(id) DO UPDATE SET label=excluded.label,joinCodeRequired=excluded.joinCodeRequired,
             allowJoinWhilePaused=excluded.allowJoinWhilePaused,returnSeconds=excluded.returnSeconds,ticketPrefix=excluded.ticketPrefix,enabled=1`,
        queue.id, queue.company, queue.location, queue.label, Number(queue.joinCodeRequired ?? false),
        Number(queue.allowJoinWhilePaused ?? false), queue.returnSeconds ?? null, queue.ticketPrefix ?? 'A')
        for (const counter of queue.counters) {
          const { id } = get(`INSERT INTO counters(companyId,locationId,slug,label) VALUES (?,?,?,?)
                              ON CONFLICT(companyId,locationId,slug) DO UPDATE SET label=excluded.label RETURNING id`,
          queue.company, queue.location, counter.id, counter.label)
          run(`INSERT INTO queue_counters(queueId,counterId) VALUES (?,?)
               ON CONFLICT(queueId,counterId) DO UPDATE SET enabled=1`, queue.id, id)
        }
      }
      const stranded = get(`SELECT t.id FROM tickets t JOIN queues q ON q.id=t.queueId
                            LEFT JOIN queue_counters qc ON qc.queueId=t.queueId AND qc.counterId=t.counterId
                            WHERE (q.enabled=0 AND t.status IN ('waiting','called','arrived'))
                               OR (t.status IN ('called','arrived') AND qc.enabled=0)
                            LIMIT 1`)
      if (stranded) {
        throw Error('Resolve waiting or active tickets before removing their queue or active counter')
      }
    },
    queue: id => get(`SELECT q.*, l.label AS location, c.label AS companyName FROM queues q
                      JOIN locations l ON l.companyId=q.companyId AND l.id=q.locationId
                      JOIN companies c ON c.id=q.companyId WHERE q.id=? AND q.enabled=1 AND c.suspended=0`, id),
    counters: (queue, now) => all(`SELECT c.id, c.slug, c.label, c.closed, c.reason, c.durationMinutes, c.resumeAt,
                                  c.paused AND (c.resumeAt IS NULL OR c.resumeAt > ?) AS paused,
                                  c.revision + (c.resumeAt IS NOT NULL AND c.resumeAt <= ?) AS revision,
                                  CASE WHEN t.queueId=qc.queueId THEN t.number END AS active,
                                  CASE WHEN t.queueId=qc.queueId THEN t.status END AS status,
                                  t.id IS NOT NULL AS busy
                           FROM queue_counters qc JOIN counters c ON c.id=qc.counterId
                           LEFT JOIN tickets t ON t.counterId=c.id AND t.status IN ('called','arrived')
                           WHERE qc.queueId=? AND qc.enabled=1 ORDER BY c.id`, now, now, queue),
    namedCounter: id => get('SELECT slug,label FROM counters WHERE id=?', id),
    queuePause: (queue, paused, message) => run('UPDATE queues SET paused=?,pauseMessage=? WHERE id=?', Number(paused), message, queue),
    setCounter: (id, paused, closed, reason, duration, resumeAt, revision) =>
      run(`UPDATE counters SET paused=?,closed=?,reason=?,durationMinutes=?,resumeAt=?,revision=? WHERE id=?`,
        Number(paused), Number(closed), reason, duration, resumeAt, revision, id),
    setJoinCode: (queue, hash, expires) => run('UPDATE queues SET joinCodeHash=?, joinCodeExpiresAt=? WHERE id=?', hash, expires, queue),
    event: (queue, kind, now) => run('INSERT INTO queue_events(queueId,kind,occurredAt) VALUES (?,?,?)', queue, kind, now),
    metrics(queue, start, end) {
      const { walkIns } = get(`SELECT count(*) AS walkIns FROM tickets
        WHERE queueId=? AND source='walk-in' AND joinedAt>=? AND joinedAt<?`, queue, start, end)
      const hours = all(`SELECT CAST((occurredAt-?)/3600 AS INTEGER) AS bucket,
        count(*) FILTER (WHERE kind='completed') AS completed,
        count(*) FILTER (WHERE kind='missed') AS missed,
        count(*) FILTER (WHERE kind='intervention') AS interventions
        FROM queue_events WHERE queueId=? AND occurredAt>=? AND occurredAt<?
        GROUP BY bucket`, start, queue, start, end)
      const completedByHour = Array(Math.ceil((end - start) / 3600)).fill(0)
      const totals = { completed: 0, missed: 0, interventions: 0, walkIns, completedByHour }
      for (const hour of hours) {
        completedByHour[hour.bucket] = hour.completed
        totals.completed += hour.completed
        totals.missed += hour.missed
        totals.interventions += hour.interventions
      }
      return totals
    },
    session: hash => get('SELECT username,credentialStamp,expiresAt FROM staff_sessions WHERE tokenHash=?', hash),
    startSession(hash, username, stamp, expires, now) {
      run('DELETE FROM staff_sessions WHERE expiresAt<=?', now)
      run('INSERT INTO staff_sessions VALUES (?,?,?,?)', hash, username, stamp, expires)
    },
    endSession: hash => run('DELETE FROM staff_sessions WHERE tokenHash=?', hash),
    useRateLimit(hash, now, window, limit) {
      const { hits, startAt } = get(`INSERT INTO rate_windows VALUES (?,?,1) ON CONFLICT(keyHash) DO UPDATE
        SET startAt=CASE WHEN startAt <= ? THEN excluded.startAt ELSE startAt END,
            hits=CASE WHEN startAt <= ? THEN 1 ELSE min(hits+1,?) END RETURNING hits,startAt`,
      hash, now, now-window, now-window, limit+1)
      // Avoid keeping old request buckets indefinitely during continuous use.
      if (now >= nextCleanup) {
        run('DELETE FROM rate_windows WHERE startAt<?', now-3600)
        nextCleanup = now + 300
      }
      return hits <= limit ? 0 : startAt + window - now
    }
  }
}
