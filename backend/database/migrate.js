import { readFileSync } from 'node:fs'

// Append migrations in version order. The repository holds a write transaction
// across version detection, schema updates and the final version change.
const migrations = [
  '001-tickets.sql', '002-ticket-lifecycle.sql', '003-pilot-queues.sql', '004-queue-operations.sql', '005-call-alerts.sql',
  '006-company-setup.sql'
]
export const schemaVersion = migrations.length

export function migrate(db) {
  const { user_version: version } = db.prepare('PRAGMA user_version').get()
  if (version > schemaVersion) throw Error('Database schema is newer than this server')
  if (version === schemaVersion) return

  for (const filename of migrations.slice(version)) {
    const file = new URL('./migrations/' + filename, import.meta.url)
    db.exec(readFileSync(file, 'utf8'))
  }
  db.exec('PRAGMA user_version=' + schemaVersion)
}
