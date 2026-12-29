export function accountQueries(db) {
  const get = (sql, ...params) => db.prepare(sql).get(...params)
  const all = (sql, ...params) => db.prepare(sql).all(...params)
  const run = (sql, ...params) => db.prepare(sql).run(...params)
  const endSessions = username => run('DELETE FROM staff_sessions WHERE username=?', username)

  return {
    installed: () => Boolean(get('SELECT 1 FROM installation')),
    markInstalled: source => run('INSERT INTO installation VALUES (1,?)', source),
    hasPilotData: () => Boolean(get(`SELECT 1 FROM queues WHERE id!='main' OR label!='Main counter'
      UNION ALL SELECT 1 FROM tickets LIMIT 1`)),
    companyExists: id => Boolean(get('SELECT 1 FROM companies WHERE id=?', id)),
    addCompany: (id, label) => run('INSERT INTO companies(id,label) VALUES (?,?)', id, label),
    account: username => get('SELECT * FROM accounts WHERE username=?', username),
    addAccount: (username, role, companyId) =>
      run('INSERT INTO accounts(username,role,companyId) VALUES (?,?,?)', username, role, companyId),
    allowedQueues({ username, role, companyId }) {
      if (role === 'product') return []
      const rows = role === 'admin'
        ? all('SELECT id FROM queues WHERE enabled=1 AND companyId=? ORDER BY rowid', companyId)
        : all(`SELECT q.id FROM staff_queues s JOIN queues q ON q.id=s.queueId
               WHERE s.username=? AND q.enabled=1 AND q.companyId IN (SELECT id FROM companies WHERE suspended=0) AND (? IS NULL OR q.companyId=?) ORDER BY s.rowid`,
        username, companyId, companyId)
      return rows.map(row => row.id)
    },
    assignQueues(username, queues) {
      run('DELETE FROM staff_queues WHERE username=?', username)
      for (const id of new Set(queues)) run('INSERT INTO staff_queues VALUES (?,?)', username, id)
      endSessions(username)
    },
    disableAccount(username) {
      run('UPDATE accounts SET disabled=1,setupHash=NULL,setupExpiresAt=NULL WHERE username=?', username)
      endSessions(username)
    },
    issueSetup: (username, hash, expiresAt) =>
      run('UPDATE accounts SET setupHash=?,setupExpiresAt=? WHERE username=?', hash, expiresAt, username),
    pendingSetup: hash => get(`SELECT username,role,companyId FROM accounts
      WHERE disabled=0 AND verifier IS NULL AND setupHash=? AND setupExpiresAt>unixepoch()`, hash),
    setCredential(username, salt, verifier) {
      run('UPDATE accounts SET salt=?,verifier=?,setupHash=NULL,setupExpiresAt=NULL WHERE username=?',
        salt, verifier, username)
      endSessions(username)
    }
  }
}
