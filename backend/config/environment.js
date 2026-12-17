import { validGeofence } from '../services/geolocation.js'
import { loadVapid } from '../services/push.js'

const slug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const isSlug = value => typeof value === 'string' && value.length <= 64 && slug.test(value)
const isLabel = value => typeof value === 'string' && value.trim().length > 0 && value.length <= 80
const defaults = {
  queues: [{
    id: 'main', company: 'demo-company', location: 'demo-location',
    locationLabel: 'Demo location', label: 'Main counter', joinCodeRequired: false,
    counters: [{ id: 'counter-1', label: 'Counter 1' }, { id: 'counter-2', label: 'Counter 2' }]
  }],
  staff: []
}

function pilotConfig(raw) {
  if (!raw) return defaults
  let config
  try { config = JSON.parse(raw) }
  catch { throw Error('QUEUE_PILOT_CONFIG must be valid JSON') }
  if (!config || !Array.isArray(config.queues) || !config.queues.length || !Array.isArray(config.staff)) {
    throw Error('QUEUE_PILOT_CONFIG requires queues and staff arrays')
  }
  const queueIds = new Set()
  const queueCompanies = new Map()
  const venueLabels = new Map()
  const counterLabels = new Map()
  for (const queue of config.queues) {
    if (!queue || ![queue.id, queue.company, queue.location].every(isSlug) ||
        !isLabel(queue.label) || !isLabel(queue.locationLabel) ||
        (queue.joinCodeRequired !== undefined && typeof queue.joinCodeRequired !== 'boolean') ||
        !Array.isArray(queue.counters) || !queue.counters.length || queueIds.has(queue.id)) {
      throw Error('QUEUE_PILOT_CONFIG contains an invalid or repeated queue')
    }
    if (queue.id === 'main' && (queue.company !== 'demo-company' || queue.location !== 'demo-location')) {
      throw Error('The main queue is reserved for the original demo location. Use another queue ID for a different location.')
    }
    if (queue.geofence !== undefined && !validGeofence(queue.geofence)) {
      throw Error('Queue geofence requires valid latitude, longitude and radiusMeters up to 10000')
    }
    const venue = queue.company + '/' + queue.location
    if (venueLabels.has(venue) && venueLabels.get(venue) !== queue.locationLabel) {
      throw Error('A pilot location must have a consistent label')
    }
    venueLabels.set(venue, queue.locationLabel)
    queueIds.add(queue.id)
    queueCompanies.set(queue.id, queue.company)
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
    if (staff.adminCompany !== undefined && (!isSlug(staff.adminCompany) ||
        !staff.queues.every(id => queueCompanies.get(id) === staff.adminCompany))) {
      throw Error('A company administrator must be configured with queues from that company')
    }
    usernames.add(staff.username)
  }
  return config
}

export function loadConfig(env = process.env) {
  const pilot = pilotConfig(env.QUEUE_PILOT_CONFIG)
  const staffKey = env.STAFF_KEY
  if ((staffKey && staffKey.length < 16) || (!staffKey && !pilot.staff.length)) {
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
    vapid: loadVapid(env),
    host: '127.0.0.1',
    port,
    staffKey,
    pilot,
    databaseFile: env.QUEUE_DB || 'data/queue.sqlite'
  }
}
