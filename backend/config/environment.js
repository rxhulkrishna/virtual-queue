import { existsSync, readFileSync } from 'node:fs'

const slug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const isSlug = value => typeof value === 'string' && value.length <= 64 && slug.test(value)
const isLabel = value => typeof value === 'string' && value.trim().length > 0 && value.length <= 80
const defaults = {
  queues: [{
    id: 'main', company: 'demo-company', location: 'demo-location',
    locationLabel: 'Demo location', label: 'Main counter', ticketPrefix: 'A', joinCodeRequired: false,
    counters: [{ id: 'counter-1', label: 'Counter 1' }, { id: 'counter-2', label: 'Counter 2' }]
  }],
  staff: []
}

export function pilotConfig(raw) {
  if (!raw) return defaults
  let config
  try { config = JSON.parse(raw) }
  catch { throw Error('QUEUE_PILOT_CONFIG must be valid JSON') }
  if (!config || !Array.isArray(config.queues) || !config.queues.length || !Array.isArray(config.staff)) {
    throw Error('QUEUE_PILOT_CONFIG requires queues and staff arrays')
  }
  const queueIds = new Set()
  const venueLabels = new Map()
  const counterLabels = new Map()
  for (const queue of config.queues) {
    if (!queue || ![queue.id, queue.company, queue.location].every(isSlug) ||
        !isLabel(queue.label) || !isLabel(queue.locationLabel) ||
        (queue.joinCodeRequired !== undefined && typeof queue.joinCodeRequired !== 'boolean') ||
        (queue.allowJoinWhilePaused !== undefined && typeof queue.allowJoinWhilePaused !== 'boolean') ||
        (queue.returnSeconds !== undefined && (!Number.isSafeInteger(queue.returnSeconds) ||
          queue.returnSeconds < 1 || queue.returnSeconds > 86400)) ||
        !Array.isArray(queue.counters) || !queue.counters.length || queueIds.has(queue.id)) {
      throw Error('QUEUE_PILOT_CONFIG contains an invalid or repeated queue')
    }
    if (queue.id === 'main' && (queue.company !== 'demo-company' || queue.location !== 'demo-location')) {
      throw Error('The main queue is reserved for the original demo location. Use another queue ID for a different location.')
    }
    if (queue.ticketPrefix === undefined) queue.ticketPrefix = 'A'
    if (typeof queue.ticketPrefix !== 'string' || !/^[A-Z]$/.test(queue.ticketPrefix)) {
      throw Error('QUEUE_PILOT_CONFIG ticketPrefix must be one uppercase letter from A to Z')
    }
    const venue = queue.company + '/' + queue.location
    if (venueLabels.has(venue) && venueLabels.get(venue) !== queue.locationLabel) {
      throw Error('A pilot location must have a consistent label')
    }
    venueLabels.set(venue, queue.locationLabel)
    queueIds.add(queue.id)
    const seen = new Set()
    for (const counter of queue.counters) {
      if (!counter || !isSlug(counter.id) || !isLabel(counter.label) || seen.has(counter.id)) {
        throw Error('QUEUE_PILOT_CONFIG contains an invalid or repeated counter')
      }
      const shared = venue + '/' + counter.id
      if (counterLabels.has(shared) && counterLabels.get(shared) !== counter.label) {
        throw Error('A shared counter must have a consistent label')
      }
      counterLabels.set(shared, counter.label)
      seen.add(counter.id)
    }
  }
  const usernames = new Set()
  for (const staff of config.staff) {
    if (!staff || typeof staff.username !== 'string' || !/^[a-z0-9][a-z0-9._-]{0,63}$/.test(staff.username) ||
        typeof staff.password !== 'string' || staff.password.length < 16 || staff.password.length > 256 ||
        !Array.isArray(staff.queues) || !staff.queues.length || !staff.queues.every(id => queueIds.has(id)) ||
        usernames.has(staff.username)) {
      throw Error('QUEUE_PILOT_CONFIG contains an invalid or repeated staff account')
    }
    usernames.add(staff.username)
  }
  return config
}

export function loadConfig(env = process.env) {
  const rawPilot = env.QUEUE_PILOT_CONFIG
  const staffKey = env.STAFF_KEY
  const databaseFile = env.QUEUE_DB || 'data/queue.sqlite'
  const localPilot = !env.QUEUE_DB && !staffKey && rawPilot === undefined &&
    existsSync(databaseFile) && existsSync('data/pilot-local.json')
  if (staffKey && staffKey.length < 16) {
    throw Error('Set STAFF_KEY to at least 16 characters or provision individual staff accounts')
  }
  const port = Number(env.PORT ?? 3000)
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw Error('Set PORT to an integer between 0 and 65535')
  }
  const returnSeconds = Number(env.RETURN_WINDOW_SECONDS ?? 180)
  if (!Number.isSafeInteger(returnSeconds) || returnSeconds < 1 || returnSeconds > 86400) {
    throw Error('Set RETURN_WINDOW_SECONDS to an integer between 1 and 86400')
  }
  return {
    returnSeconds,
    host: '127.0.0.1',
    mail: mailConfig(env),
    port,
    staffKey,
    hasPilotConfig: Boolean(rawPilot || localPilot),
    get pilot() {
      return pilotConfig(localPilot ? readFileSync('data/pilot-local.json', 'utf8') : rawPilot)
    },
    databaseFile
  }
}

function mailConfig({ QUEUE_MAIL_KEY: key, QUEUE_MAIL_FROM: from, QUEUE_ORIGIN: origin }) {
  if (!key && !from) return null
  if (!key || !from || !origin || /[\r\n]/.test(from + key)) {
    throw Error('Configure QUEUE_MAIL_KEY, QUEUE_MAIL_FROM and QUEUE_ORIGIN together.')
  }
  const url = new URL(origin)
  if (url.origin !== origin || url.protocol !== 'https:') throw Error('Email requires QUEUE_ORIGIN to be a trusted HTTPS origin.')
  return { key, from, origin }
}
