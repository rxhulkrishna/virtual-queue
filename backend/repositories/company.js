export function companyQueries(db) {
  const get = (sql, ...params) => db.prepare(sql).get(...params)
  const all = (sql, ...params) => db.prepare(sql).all(...params)
  const run = (sql, ...params) => db.prepare(sql).run(...params)

  return {
    companyLocations: company => all('SELECT id,label FROM locations WHERE companyId=? ORDER BY id', company),
    companyQueueIds: company => all('SELECT id FROM queues WHERE companyId=? AND enabled=1 ORDER BY id', company).map(row => row.id),
    companyLocation: (company, id) => get('SELECT id,label FROM locations WHERE companyId=? AND id=?', company, id),
    companyCounter: (company, location, slug) => get(
      'SELECT id,label FROM counters WHERE companyId=? AND locationId=? AND slug=?', company, location, slug),
    insertCompanyLocation: (company, id, label) => run('INSERT INTO locations VALUES (?,?,?,1)', company, id, label),
    insertCompanyCounter: (company, location, slug, label) => get(`INSERT INTO counters(companyId,locationId,slug,label,managed)
      VALUES (?,?,?,?,1) RETURNING id`, company, location, slug, label),
    insertCompanyQueue(company, location, queue, label, counters) {
      run('INSERT INTO queues(id,companyId,locationId,label,managed) VALUES (?,?,?,?,1)', queue, company, location, label)
      for (const counter of counters) run('INSERT INTO queue_counters(queueId,counterId) VALUES (?,?)', queue, counter)
    },
    managedStaff: username => get('SELECT * FROM managed_staff WHERE username=?', username),
    insertManagedStaff(invite, { salt, verifier }, now) {
      run('INSERT INTO managed_staff VALUES (?,?,?,?,?,?)', invite.username, invite.companyId, invite.queueIds, salt, verifier, now)
    },
    staffInvitation: keyHash => get('SELECT * FROM staff_invitations WHERE keyHash=?', keyHash),
    hasActiveInvitation: (username, now) => Boolean(get(`SELECT 1 FROM staff_invitations
      WHERE username=? AND expiresAt>? AND activatedAt IS NULL LIMIT 1`, username, now)),
    insertInvitation: (keyHash, company, username, queueIds, operator, expiresAt) => run(
      'INSERT INTO staff_invitations VALUES (?,?,?,?,?,?,NULL)', keyHash, company, username, queueIds, operator, expiresAt),
    activateInvitation: (keyHash, now) => run('UPDATE staff_invitations SET activatedAt=? WHERE keyHash=?', now, keyHash)
  }
}
