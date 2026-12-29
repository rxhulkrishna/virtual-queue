import { readFileSync } from 'node:fs'

// Append migrations in version order. The repository holds a write transaction
// across version detection, schema updates and the final version change.
const migrations = [
  '001-tickets.sql',
  '002-ticket-lifecycle.sql',
  '003-pilot-queues.sql',
  '004-ticket-join-time.sql',
  '005-ticket-transfers.sql',
  '006-queue-intake.sql',
  '007-live-revisions.sql',
  '008-counter-operations.sql',
  '009-display-announcements.sql',
  '010-accounts.sql',
  '011-settings.sql',
  '012-product-admin.sql',
  '013-access.sql',
  '014-insights.sql'
]

export function migrate(db) {
  const { user_version: version } = db.prepare('PRAGMA user_version').get()
  if (version > migrations.length) throw Error('Database schema is newer than this server')
  if (version === migrations.length) return

  for (const filename of migrations.slice(version)) {
    const file = new URL('./migrations/' + filename, import.meta.url)
    db.exec(readFileSync(file, 'utf8'))
  }
  db.exec('PRAGMA user_version=' + migrations.length)
}
