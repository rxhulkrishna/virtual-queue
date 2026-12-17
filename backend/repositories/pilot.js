export function pilotQueries(db) {
  const get = (sql, ...params) => db.prepare(sql).get(...params)
  const all = (sql, ...params) => db.prepare(sql).all(...params)
  const run = (sql, ...params) => db.prepare(sql).run(...params)

  let nextCleanup = 0

  return {
    provision(queues) {
      run('UPDATE queues SET enabled=0 WHERE managed=0')
      run('UPDATE queue_counters SET enabled=0 WHERE queueId IN (SELECT id FROM queues WHERE managed=0)')
      for (const queue of queues) {
        run('INSERT OR IGNORE INTO companies VALUES (?)', queue.company)
        const location = get(`INSERT INTO locations(companyId,id,label) VALUES (?,?,?)
          ON CONFLICT(companyId,id) DO UPDATE SET label=excluded.label
          WHERE locations.managed=0 OR locations.label=excluded.label RETURNING id`,
        queue.company, queue.location, queue.locationLabel)
        if (!location) throw Error('Configuration cannot rename a company-managed location')
        const existing = get('SELECT companyId,locationId,managed FROM queues WHERE id=?', queue.id)
        if (existing && (existing.companyId !== queue.company || existing.locationId !== queue.location)) {
          throw Error('An existing queue ID cannot move to a different company or location')
        }
        if (existing?.managed) throw Error('Configuration cannot overwrite a company-managed queue')
        run(`INSERT INTO queues(id,companyId,locationId,label,joinCodeRequired) VALUES (?,?,?,?,?)
             ON CONFLICT(id) DO UPDATE SET label=excluded.label,joinCodeRequired=excluded.joinCodeRequired,enabled=1`,
        queue.id, queue.company, queue.location, queue.label, Number(queue.joinCodeRequired ?? false))
        for (const counter of queue.counters) {
          const saved = get(`INSERT INTO counters(companyId,locationId,slug,label) VALUES (?,?,?,?)
            ON CONFLICT(companyId,locationId,slug) DO UPDATE SET label=excluded.label
            WHERE counters.managed=0 OR counters.label=excluded.label RETURNING id`,
          queue.company, queue.location, counter.id, counter.label)
          if (!saved) throw Error('Configuration cannot rename a company-managed counter')
          run(`INSERT INTO queue_counters(queueId,counterId) VALUES (?,?)
               ON CONFLICT(queueId,counterId) DO UPDATE SET enabled=1`, queue.id, saved.id)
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
    queue: (id, { includeDisabled = false } = {}) => get(`SELECT q.*, l.label AS location FROM queues q
      JOIN locations l ON l.companyId=q.companyId AND l.id=q.locationId
      WHERE q.id=? AND (q.enabled=1 OR ?)`, id, Number(includeDisabled)),
    counters: queue => all(`SELECT c.id, c.slug, c.label, c.paused,
                                  CASE WHEN t.queueId=qc.queueId THEN t.number END AS active, t.id IS NOT NULL AS busy, t.calledAt
                           FROM queue_counters qc JOIN counters c ON c.id=qc.counterId
                           LEFT JOIN tickets t ON t.counterId=c.id AND t.status IN ('called','arrived')
                           WHERE qc.queueId=? AND qc.enabled=1 ORDER BY c.id`, queue),
    namedCounter: id => get('SELECT slug,label FROM counters WHERE id=?', id),
    queuePause: (queue, paused, message) => run('UPDATE queues SET paused=?,pauseMessage=? WHERE id=?', Number(paused), message, queue),
    counterPause: (counter, paused) => run('UPDATE counters SET paused=? WHERE id=?', Number(paused), counter),
    setJoinCode: (queue, hash, expires) => run('UPDATE queues SET joinCodeHash=?, joinCodeExpiresAt=? WHERE id=?', hash, expires, queue),
    event: (queue, kind, now) => run('INSERT INTO queue_events(queueId,kind,occurredAt) VALUES (?,?,?)', queue, kind, now),
    completedVisitDurations: (queue, since, now) => all(`SELECT resolvedAt - calledAt AS seconds
      FROM tickets WHERE queueId=? AND status='completed' AND resolvedAt BETWEEN ? AND ?
      AND calledAt < resolvedAt ORDER BY resolvedAt DESC LIMIT 40`, queue, since, now).map(row => row.seconds),
    metrics: (queue, start, end) => get(`SELECT count(*) FILTER (WHERE kind='completed') AS completed,
      count(*) FILTER (WHERE kind='missed') AS missed,
      count(*) FILTER (WHERE kind='intervention') AS interventions
      FROM queue_events WHERE queueId=? AND occurredAt>=? AND occurredAt<?`, queue, start, end),
    session: hash => get('SELECT username,credentialStamp,expiresAt FROM staff_sessions WHERE tokenHash=?', hash),
    startSession(hash, username, stamp, expires, now) {
      run('DELETE FROM staff_sessions WHERE expiresAt<=?', now)
      run('INSERT INTO staff_sessions VALUES (?,?,?,?)', hash, username, stamp, expires)
    },
    endSession: hash => run('DELETE FROM staff_sessions WHERE tokenHash=?', hash),
    useRateLimit(hash, now, window, limit) {
      const { hits } = get(`INSERT INTO rate_windows VALUES (?,?,1) ON CONFLICT(keyHash) DO UPDATE
        SET startAt=CASE WHEN startAt <= ? THEN excluded.startAt ELSE startAt END,
            hits=CASE WHEN startAt <= ? THEN 1 ELSE min(hits+1,?) END RETURNING hits`,
      hash, now, now-window, now-window, limit+1)
      // Avoid keeping old request buckets indefinitely during continuous use.
      if (now >= nextCleanup) {
        run('DELETE FROM rate_windows WHERE startAt<?', now-3600)
        nextCleanup = now + 300
      }
      return hits <= limit
    }
  }
}
