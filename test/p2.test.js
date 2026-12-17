import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import test from 'node:test'
import { loadConfig } from '../backend/config/environment.js'
import { createRouter } from '../backend/http/routes.js'
import { openRepository } from '../backend/repositories/tickets.js'
import { createQueue } from '../backend/services/queue.js'
import { createStaffAuth } from '../backend/services/staff-auth.js'

const token = () => randomBytes(32).toString('hex')

test('location is required only for fresh self-service joins to a configured queue', t => {
  const staffKey = token()
  const env = { STAFF_KEY: staffKey }
  const { pilot } = loadConfig(env)
  const geofence = { latitude: 12.345678, longitude: 78.987654, radiusMeters: 120 }
  const queues = [{ ...pilot.queues[0], geofence }]
  const configured = geofence => ({
    ...env, QUEUE_PILOT_CONFIG: JSON.stringify({ queues: [{ ...queues[0], geofence }], staff: [] })
  })
  assert.throws(() => loadConfig(configured({ ...geofence, latitude: 91 })), /Queue geofence/)
  assert.deepEqual(loadConfig(configured(geofence)).pilot.queues[0].geofence, geofence)

  const repo = openRepository(':memory:')
  t.after(() => repo.close())
  repo.write(() => repo.provision(queues))
  const queue = createQueue(repo, 180, new Map([['main', geofence]]))
  const auth = createStaffAuth(repo, { staff: [], staffKey })
  const router = createRouter(queue, auth)
  const key = token()
  const join = location => router('/api/join', { key, location })

  assert.equal(router('/api/display', {}).geolocationRequired, true)
  assert.equal(createQueue(repo).display().geolocationRequired, false)
  assert.throws(() => join(), { status: 403 })
  assert.throws(() => join({ latitude: 0, longitude: 0, accuracy: 15 }), { status: 403 })
  assert.throws(() => join({ latitude: geofence.latitude, longitude: geofence.longitude, accuracy: 121 }), { status: 403 })
  assert.equal(router('/api/display', {}).count, 0)

  const point = { latitude: geofence.latitude + 0.0001, longitude: geofence.longitude, accuracy: 15 }
  const joined = join(point)
  assert.deepEqual(join(), joined)
  assert.deepEqual(router('/api/ticket', { key }), joined)
  assert.equal(Object.hasOwn(joined, 'location'), false)
  assert.equal(Object.hasOwn(repo.visit(joined.id), 'latitude'), false)
  const assisted = router('/api/staff/walk-in', { key: token() }, 'Bearer ' + staffKey)
  assert.equal(assisted.number, joined.number + 1)
  assert.equal(router('/api/display', {}).count, 2)
})

test('a synthetic queue wait falls within the estimate when enough recent visits are available', t => {
  const repo = openRepository(':memory:')
  t.after(() => repo.close())
  const queue = createQueue(repo)
  const visitors = [token(), token(), token()]
  const [first, second, target] = visitors.map(key => queue.join(key))
  assert.equal(target.waitEstimate, null)
  queue.pause('main', 'counter-2', true)
  const counter = repo.counters('main')[0].id
  const now = repo.now()

  repo.write(() => {
    for (const duration of [120, 120, 120, 150, 150, 180, 180, 180]) {
      const key = token()
      repo.insert(key, 'visitor', 'main')
      const { id } = repo.find(key)
      repo.markCalled(id, counter, now - 600 - duration, now - 450)
      repo.resolve(id, 'completed', now - 600)
    }
  })
  const forecast = queue.recover(visitors[2])
  assert.equal(forecast.ahead, 2)
  assert.deepEqual(forecast.waitEstimate, { minMinutes: 4, maxMinutes: 8 })
  queue.pause('main', undefined, true, 'Short break')
  assert.equal(queue.recover(visitors[2]).waitEstimate, null)
  queue.pause('main', undefined, false)

  // On a synthetic clock, the two people ahead each take three minutes.
  repo.write(() => {
    repo.markCalled(first.id, counter, now, now + 180)
    repo.resolve(first.id, 'completed', now + 180)
    repo.markCalled(second.id, counter, now + 180, now + 360)
    repo.resolve(second.id, 'completed', now + 360)
    repo.markCalled(target.id, counter, now + 360, now + 540)
  })
  const observedMinutes = (repo.visit(target.id).calledAt - now) / 60
  assert.ok(observedMinutes >= forecast.waitEstimate.minMinutes)
  assert.ok(observedMinutes <= forecast.waitEstimate.maxMinutes)
  assert.equal(queue.recover(visitors[2]).waitEstimate, null)
})
