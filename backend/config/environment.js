export function loadConfig(env = process.env) {
  const staffKey = env.STAFF_KEY
  if (!staffKey || staffKey.length < 16) throw Error('Set STAFF_KEY to at least 16 characters')

  const port = Number(env.PORT ?? 3000)
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw Error('Set PORT to an integer between 0 and 65535')
  }

  return {
    host: '127.0.0.1',
    port,
    staffKey,
    databaseFile: env.QUEUE_DB || 'data/queue.sqlite'
  }
}
