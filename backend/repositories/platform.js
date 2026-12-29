export function platformQueries(db) {
  const get = (sql, ...args) => db.prepare(sql).get(...args)
  const all = (sql, ...args) => db.prepare(sql).all(...args)
  const revision = company => company
    ? get('SELECT staffRevision FROM companies WHERE id=?', company).staffRevision
    : get('SELECT revision FROM platform').revision

  return {
    hasProductAdmin: () => Boolean(get("SELECT 1 FROM accounts WHERE role='product'")),
    platformState: () => get('SELECT revision,bootstrapHash,expiresAt FROM platform'),
    saveBootstrap: (hash, expiresAt) => db.prepare('UPDATE platform SET bootstrapHash=?,expiresAt=?').run(hash, expiresAt),
    accessRevision: revision,
    advanceAccess: company => company
      ? db.prepare('UPDATE companies SET staffRevision=staffRevision+1 WHERE id=?').run(company)
      : db.prepare('UPDATE platform SET revision=revision+1').run(),
    platformSnapshot(company = null) {
      const companies = all(`SELECT id,label,suspended FROM companies WHERE (? IS NULL OR id=?) AND
        (id!='demo-company' OR EXISTS(SELECT 1 FROM queues WHERE companyId=companies.id AND enabled=1) OR
        EXISTS(SELECT 1 FROM accounts WHERE companyId=companies.id) OR
        EXISTS(SELECT 1 FROM tickets t JOIN queues q ON q.id=t.queueId WHERE q.companyId=companies.id))
        ORDER BY label COLLATE NOCASE,id`, company, company)
      const byCompany = new Map()
      for (const item of companies) {
        item.suspended = Boolean(item.suspended)
        item.queues = []
        byCompany.set(item.id, item.queues)
      }
      for (const { companyId, id, label, location, enabled } of all(`SELECT q.companyId,q.id,q.label,l.label AS location,q.enabled
        FROM queues q JOIN locations l ON l.companyId=q.companyId AND l.id=q.locationId
        WHERE ? IS NULL OR q.companyId=? ORDER BY l.label,q.label,q.id`, company, company)) {
        byCompany.get(companyId)?.push({ id, label, location, enabled: Boolean(enabled) })
      }
      const accounts = all(`SELECT username,role,companyId,fullName,email,employeeId,
        (SELECT at FROM audit_log WHERE actor=a.username AND action='Signed in' ORDER BY id DESC LIMIT 1) AS lastLoginAt,
        (SELECT count(*) FROM staff_sessions WHERE username=a.username AND expiresAt>unixepoch()) AS sessions,
        CASE WHEN archived THEN 'archived' WHEN disabled THEN 'disabled' WHEN verifier IS NOT NULL THEN 'active'
          WHEN setupExpiresAt>unixepoch() THEN 'pending' ELSE 'expired' END AS status
        FROM accounts a WHERE role=? AND (? IS NULL OR companyId=?) ORDER BY username`,
      company ? 'staff' : 'admin', company, company)
      const byUser = new Map()
      for (const account of accounts) {
        account.queues = []
        byUser.set(account.username, account.queues)
      }
      if (company) {
        for (const { username, queueId } of all(`SELECT s.username,s.queueId FROM staff_queues s
          JOIN queues q ON q.id=s.queueId WHERE q.companyId=? ORDER BY s.rowid`, company)) {
          byUser.get(username)?.push(queueId)
        }
      }
      return { revision: revision(company), companies, accounts }
    }
  }
}
