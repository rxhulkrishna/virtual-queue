export function settingsQueries(db) {
  const get = (sql, ...args) => db.prepare(sql).get(...args)
  const all = (sql, ...args) => db.prepare(sql).all(...args)
  const run = (sql, ...args) => db.prepare(sql).run(...args)
  return {
    countersAtLocation: queue => all(`SELECT c.slug,
      c.closed OR (c.paused AND (c.resumeAt IS NULL OR c.resumeAt>unixepoch())) AS unavailable
      FROM counters c JOIN queues q ON q.companyId=c.companyId AND q.locationId=c.locationId WHERE q.id=?`, queue),
    receiptQueue: id => get('SELECT q.*,c.suspended,c.label AS companyName FROM queues q JOIN companies c ON q.companyId=c.id WHERE q.id=?', id),
    companySettings(companyId) {
      const { revision, ...company } = get('SELECT id,label,revision FROM companies WHERE id=?', companyId)
      const id = company.id
      const locations = all('SELECT id,label FROM locations WHERE companyId=? ORDER BY rowid', id)
      const counters = all('SELECT slug AS id,label,locationId AS location FROM counters WHERE companyId=? ORDER BY id', id)
      const queues = all(`SELECT id,label,locationId AS location,ticketPrefix,joinCodeRequired,allowJoinWhilePaused,
        returnSeconds,waitingCapacity AS capacity,enabled FROM queues WHERE companyId=? ORDER BY rowid`, id)
      const byId = new Map()
      for (const queue of queues) {
        for (const flag of ['joinCodeRequired','allowJoinWhilePaused','enabled']) queue[flag] = Boolean(queue[flag])
        queue.counters = []
        byId.set(queue.id, queue)
      }
      for (const { queueId, slug } of all(`SELECT qc.queueId,c.slug FROM queue_counters qc
        JOIN counters c ON qc.counterId=c.id JOIN queues q ON qc.queueId=q.id
        WHERE q.companyId=? AND c.companyId=q.companyId AND qc.enabled=1 ORDER BY c.id`, id)) {
        byId.get(queueId).counters.push(slug)
      }
      return { company, revision, locations, counters, queues }
    },
    renameCompany: (company, label) => run('UPDATE companies SET label=? WHERE id=?', label, company),
    saveLocation(company, { id, label }) {
      run(`INSERT INTO locations(companyId,id,label) VALUES(?,?,?)
        ON CONFLICT(companyId,id) DO UPDATE SET label=excluded.label`, company, id, label)
      run('UPDATE queues SET publicRevision=publicRevision+1 WHERE companyId=? AND locationId=?', company, id)
    },
    saveCounter(company, { id, label, location }) {
      const counter = get(`INSERT INTO counters(companyId,locationId,slug,label) VALUES(?,?,?,?)
        ON CONFLICT(companyId,locationId,slug) DO UPDATE SET label=excluded.label RETURNING id`,
      company, location, id, label)
      run(`UPDATE queues SET publicRevision=publicRevision+1 WHERE id IN
        (SELECT queueId FROM queue_counters WHERE counterId=? AND enabled=1)`, counter.id)
    },
    saveQueue(company, q, previous) {
      if (previous && previous.ticketPrefix !== q.ticketPrefix) {
        run('UPDATE tickets SET issuedPrefix=? WHERE queueId=? AND issuedPrefix IS NULL', previous.ticketPrefix, q.id)
      }
      run(`INSERT INTO queues(id,companyId,locationId,label,ticketPrefix,joinCodeRequired,allowJoinWhilePaused,
        returnSeconds,waitingCapacity,enabled) VALUES(?,?,?,?,?,?,?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET label=excluded.label,ticketPrefix=excluded.ticketPrefix,
        joinCodeRequired=excluded.joinCodeRequired,allowJoinWhilePaused=excluded.allowJoinWhilePaused,
        returnSeconds=excluded.returnSeconds,waitingCapacity=excluded.waitingCapacity,enabled=excluded.enabled,
        intakeRevision=intakeRevision+(waitingCapacity IS NOT excluded.waitingCapacity),
        publicRevision=publicRevision+1 WHERE companyId=excluded.companyId AND locationId=excluded.locationId`,
      q.id, company, q.location, q.label, q.ticketPrefix, Number(q.joinCodeRequired), Number(q.allowJoinWhilePaused),
      q.returnSeconds, q.capacity, Number(q.enabled))
      if (!q.enabled || previous?.joinCodeRequired !== q.joinCodeRequired) {
        run('UPDATE queues SET joinCodeHash=NULL,joinCodeExpiresAt=NULL WHERE id=?', q.id)
      }
      run('UPDATE queue_counters SET enabled=0 WHERE queueId=?', q.id)
      run(`INSERT INTO queue_counters(queueId,counterId)
        SELECT ?,id FROM counters WHERE companyId=? AND locationId=? AND slug IN (SELECT value FROM json_each(?))
        ON CONFLICT(queueId,counterId) DO UPDATE SET enabled=1`, q.id, company, q.location, JSON.stringify(q.counters))
    },
    advanceSettings: (company, revision) =>
      run('UPDATE companies SET revision=? WHERE id=?', revision + 1, company)
  }
}
