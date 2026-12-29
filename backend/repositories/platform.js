export function platformQueries(db) {
  const get = (sql, ...args) => db.prepare(sql).get(...args)
  const all = sql => db.prepare(sql).all()
  return {
    hasProductAdmin: () => Boolean(get("SELECT 1 FROM accounts WHERE role='product'")),
    platformState: () => get('SELECT revision,bootstrapHash,expiresAt FROM platform'),
    saveBootstrap: (hash, expiresAt) => db.prepare('UPDATE platform SET bootstrapHash=?,expiresAt=?').run(hash, expiresAt),
    platformSnapshot() {
      const { revision } = get('SELECT revision FROM platform')
      const companies = all(`SELECT id,label FROM companies WHERE id!='demo-company' OR
        EXISTS(SELECT 1 FROM queues WHERE companyId=companies.id AND enabled=1) OR
        EXISTS(SELECT 1 FROM accounts WHERE companyId=companies.id) OR
        EXISTS(SELECT 1 FROM tickets t JOIN queues q ON q.id=t.queueId WHERE q.companyId=companies.id)
        ORDER BY label COLLATE NOCASE,id`)
      const byCompany = new Map()
      for (const company of companies) {
        company.queues = []
        byCompany.set(company.id, company.queues)
      }
      for (const { companyId, id, label, location, enabled } of all(`SELECT q.companyId,q.id,q.label,l.label AS location,q.enabled
        FROM queues q JOIN locations l ON l.companyId=q.companyId AND l.id=q.locationId
        ORDER BY l.label,q.label,q.id`)) {
        byCompany.get(companyId)?.push({ id, label, location, enabled: Boolean(enabled) })
      }
      const accounts = all(`SELECT username,role,companyId,
        CASE WHEN disabled THEN 'disabled' WHEN verifier IS NOT NULL THEN 'active'
          WHEN setupExpiresAt>unixepoch() THEN 'pending' ELSE 'expired' END AS status
        FROM accounts WHERE role!='product' ORDER BY username`)
      const byUser = new Map()
      for (const account of accounts) {
        account.queues = []
        byUser.set(account.username, account.queues)
      }
      for (const { username, queueId } of all('SELECT username,queueId FROM staff_queues ORDER BY rowid')) {
        byUser.get(username)?.push(queueId)
      }
      return { revision, companies, accounts }
    }
  }
}
