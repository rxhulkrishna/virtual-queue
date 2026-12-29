export function identityQueries(db) {
  const get = (sql, ...params) => db.prepare(sql).get(...params)
  const all = (sql, ...params) => db.prepare(sql).all(...params)
  const run = (sql, ...params) => db.prepare(sql).run(...params)

  return {
    audit: (actor, action, target, companyId = null) =>
      run('INSERT INTO audit_log(actor,action,target,companyId) VALUES (?,?,?,?)', actor, action, target, companyId),
    auditEvents: companyId => all(`SELECT at,actor,action,target,companyId FROM audit_log
      WHERE companyId IS ? ORDER BY id DESC LIMIT 500`, companyId),
    lastLogin: username => get(`SELECT at FROM audit_log WHERE actor=? AND action='Signed in'
      ORDER BY id DESC LIMIT 1`, username)?.at ?? null,
    activeSessions: (username, hash) => all(`SELECT tokenHash=? AS current,expiresAt FROM staff_sessions
      WHERE username=? AND expiresAt>unixepoch() ORDER BY current DESC,expiresAt DESC`, hash, username)
      .map(row => ({ ...row, current: Boolean(row.current) })),
    revoke: username => run('DELETE FROM staff_sessions WHERE username=?', username),
    byEmail: email => get("SELECT * FROM accounts WHERE email!='' AND email=? COLLATE NOCASE", email),
    changeDetails: (username, { fullName, email, employeeId }) =>
      run('UPDATE accounts SET fullName=?,email=?,employeeId=? WHERE username=?', fullName, email, employeeId, username),
    changeAccess(username, disabled, archived) {
      run('UPDATE accounts SET disabled=?,archived=?,setupHash=NULL,setupExpiresAt=NULL WHERE username=?',
        Number(disabled), Number(archived), username)
      run('DELETE FROM staff_sessions WHERE username=?', username)
    },
    saveReset(username, channel, hash) {
      run('DELETE FROM password_resets WHERE expiresAt<=unixepoch()')
      if (channel === 'admin') run('DELETE FROM password_resets WHERE username=?', username)
      run(`INSERT INTO password_resets VALUES(?,?,?,unixepoch()+1800)
        ON CONFLICT(username,channel) DO UPDATE SET tokenHash=excluded.tokenHash,expiresAt=excluded.expiresAt`,
      username, channel, hash)
    },
    pendingReset: hash => get(`SELECT a.username,a.role,a.companyId FROM accounts a
      JOIN password_resets r ON r.username=a.username WHERE r.tokenHash=? AND r.expiresAt>unixepoch()
      AND a.disabled=0 AND a.verifier IS NOT NULL`, hash),
    suspended: id => Boolean(id && get('SELECT suspended FROM companies WHERE id=?', id)?.suspended),
    unresolvedCompany: id => Boolean(get(`SELECT 1 FROM tickets t JOIN queues q ON t.queueId=q.id
      WHERE q.companyId=? AND t.status IN ('waiting','called','arrived') LIMIT 1`, id)),
    setSuspended(id, suspended) {
      run('UPDATE companies SET suspended=? WHERE id=?', Number(suspended), id)
      if (!suspended) return
      run(`DELETE FROM staff_sessions WHERE username IN
        (SELECT username FROM accounts WHERE companyId=? UNION SELECT s.username FROM staff_queues s
        JOIN queues q ON q.id=s.queueId WHERE q.companyId=?)`, id, id)
      run('DELETE FROM password_resets WHERE username IN (SELECT username FROM accounts WHERE companyId=?)', id)
      run('UPDATE queues SET joinCodeHash=NULL,joinCodeExpiresAt=NULL WHERE companyId=?', id)
    }
  }
}
