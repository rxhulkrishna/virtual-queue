export function insightQueries(db) {
  const all = (sql, ...params) => db.prepare(sql).all(...params)
  return {
    recentService: (id, now) => all(`SELECT resolvedAt-arrivedAt AS seconds FROM tickets
      WHERE queueId=? AND status='completed' AND resolvedAt>=? AND resolvedAt>arrivedAt
      ORDER BY resolvedAt DESC LIMIT 30`, id, now - 7 * 86400),
    reportRows({ companyId, location, queue, start, end, step, now }) {
      const companies = all(`SELECT id,label,suspended FROM companies c WHERE (? IS NULL OR id=?)
        AND (id!='demo-company' OR EXISTS(SELECT 1 FROM queues WHERE companyId=c.id AND enabled=1)
          OR EXISTS(SELECT 1 FROM accounts WHERE companyId=c.id)
          OR EXISTS(SELECT 1 FROM tickets t JOIN queues q ON t.queueId=q.id WHERE q.companyId=c.id))
        ORDER BY label COLLATE NOCASE,id`, companyId, companyId)
      const scope = [companyId, companyId, location, location, queue, queue]
      const filter = '(? IS NULL OR q.companyId=?) AND (? IS NULL OR q.locationId=?) AND (? IS NULL OR q.id=?)'
      const queues = all(`SELECT q.id,q.label,q.companyId,q.locationId,l.label AS location,q.enabled,
        q.paused,q.intakeState,q.waitingCapacity FROM queues q JOIN locations l
        ON q.companyId=l.companyId AND q.locationId=l.id WHERE ${filter} ORDER BY l.label,q.label,q.id`, ...scope)
      const locations = all(`SELECT companyId,id FROM locations l WHERE (? IS NULL OR companyId=?)
        AND (? IS NULL OR id=?) AND (? IS NULL OR EXISTS(SELECT 1 FROM queues q
        WHERE q.id=? AND q.locationId=l.id AND q.companyId=l.companyId))`, ...scope)
      const counters = all(`SELECT c.id AS physical,c.slug AS id,c.label,c.companyId,c.locationId,l.label AS location,
        CASE WHEN t.status='arrived' THEN 'In service' WHEN t.status='called' THEN 'Called'
        WHEN c.closed THEN 'Closed' WHEN c.paused AND (c.resumeAt IS NULL OR c.resumeAt>?) THEN 'Paused'
        ELSE 'Available' END AS state, qc.queueId
        FROM counters c JOIN locations l ON l.companyId=c.companyId AND l.id=c.locationId
        LEFT JOIN queue_counters qc ON qc.counterId=c.id AND qc.enabled=1
        LEFT JOIN tickets t ON c.id=t.counterId AND t.status IN ('called','arrived')
        WHERE (? IS NULL OR c.companyId=?) AND (? IS NULL OR c.locationId=?) AND (? IS NULL OR qc.queueId=?)
        ORDER BY c.id`, now, ...scope)
      const staff = all(`SELECT a.username,s.queueId FROM accounts a JOIN staff_queues s ON a.username=s.username
        JOIN queues q ON q.id=s.queueId WHERE a.role='staff' AND a.disabled=0 AND a.verifier IS NOT NULL
        AND q.enabled=1 AND ${filter}`, ...scope)
      const activity = []
      for (const [column, fields] of [
        ['joinedAt', "count(*) AS issued,sum(source='walk-in') AS walkIns"],
        ['resolvedAt', `sum(status='completed') AS completed,sum(status='missed') AS missed,
          sum(status IN ('cancelled','left')) AS cancelled,
          sum(CASE WHEN status='completed' AND arrivedAt IS NOT NULL THEN resolvedAt-arrivedAt ELSE 0 END) AS serviceSum,
          count(*) FILTER (WHERE status='completed' AND arrivedAt IS NOT NULL) AS serviceN`],
        ['calledAt', `sum(CASE WHEN joinedAt IS NOT NULL THEN calledAt-joinedAt ELSE 0 END) AS waitSum,
          count(joinedAt) AS waitN`],
        ['deferredAt', 'count(*) AS deferred']
      ]) {
        const rows = all(`SELECT t.queueId, CAST((t.${column}-?)/? AS INTEGER) AS bucket, ${fields} FROM tickets t
          JOIN queues q ON t.queueId=q.id WHERE ${filter} AND t.${column}>=? AND t.${column}<?
          GROUP BY t.queueId,bucket`, start, step, ...scope, start, end)
        for (const row of rows) activity.push(row)
      }
      const live = all(`SELECT t.queueId,sum(status='waiting') AS waiting,sum(status='called') AS called,
        sum(status='arrived') AS serving,? - min(joinedAt) FILTER(WHERE status='waiting') AS longestWait
        FROM tickets t JOIN queues q ON t.queueId=q.id WHERE ${filter}
        AND status IN ('waiting','called','arrived') GROUP BY t.queueId`, now, ...scope)
      return { companies, locations, queues, counters, staff, activity, live }
    }
  }
}
