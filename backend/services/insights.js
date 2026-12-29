import { fail } from '../http/errors.js'
import { helpArticles } from './manual.js'

const DAY = 86400
const fields = ['issued','completed','missed','cancelled','walkIns','deferred','waiting','called','serving',
  'waitSum','waitN','serviceSum','serviceN','activeQueues','paused','full','queues','locations']

function metrics() {
  return { ...Object.fromEntries(fields.map(key => [key, 0])), longestWait: null,
    people: new Set(), desks: new Map() }
}
function finish({ people, desks, waitN, waitSum, serviceN, serviceSum, ...rest }) {
  return { ...rest, staff: people.size, counters: desks.size,
    available: [...desks.values()].filter(state => state === 'Available').length,
    avgWait: waitN ? Math.round(waitSum / waitN) : null,
    avgService: serviceN ? Math.round(serviceSum / serviceN) : null }
}
function aggregate(target, row) {
  for (const key of fields) target[key] += row[key] ?? 0
  if (row.longestWait != null) target.longestWait = Math.max(target.longestWait ?? 0, row.longestWait)
}
function filter(value) {
  if (value == null || value === '') return null
  if (typeof value !== 'string' || value.length > 64 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value)) {
    fail(400, 'Choose a valid report filter.')
  }
  return value
}

function report(repo, session, body) {
  const product = session.role === 'product'
  const companyId = product ? filter(body.companyId) : session.companyId
  if (!product && body.companyId && body.companyId !== companyId) fail(403, 'Choose your own company.')
  if (product && (body.location || body.queue)) fail(403, 'Only company totals are available.')
  const now = repo.now()
  const start = body.start ?? now - now % DAY
  const end = body.end ?? start + DAY
  if (![start,end].every(t => Number.isSafeInteger(t) && t >= 0 && t < 253402300800) ||
      start >= end || end - start > 366 * DAY) fail(400, 'Select a date range of up to 366 days.')
  const step = end - start <= 2 * DAY ? 3600 : DAY
  const data = repo.reportRows({ start, end, step, now, companyId, location: filter(body.location), queue: filter(body.queue) })
  const series = Array.from({ length: Math.ceil((end - start) / step) }, (_, i) =>
    ({ at: start + i * step, issued: 0, completed: 0 }))
  const totals = metrics()
  const companies = new Map(data.companies.map(c => [c.id, { ...c, suspended: Boolean(c.suspended), ...metrics() }]))
  const queues = new Map(data.queues.filter(q => companies.has(q.companyId)).map(q => [q.id, {
    ...q, ...metrics(), enabled: Boolean(q.enabled), queues: 1, locations: 1,
    activeQueues: Number(q.enabled && !q.paused && q.intakeState === 'open' && !companies.get(q.companyId).suspended),
    paused: Number(q.enabled && q.paused)
  }]))
  for (const row of data.activity) {
    if (!queues.has(row.queueId)) continue
    aggregate(queues.get(row.queueId), row)
    series[row.bucket].issued += row.issued ?? 0
    series[row.bucket].completed += row.completed ?? 0
  }
  for (const row of data.live) {
    const q = queues.get(row.queueId)
    if (q) {
      aggregate(q, row)
      q.full = Number(q.enabled && q.waitingCapacity !== null && q.waiting >= q.waitingCapacity)
    }
  }
  for (const q of queues.values()) {
    aggregate(companies.get(q.companyId), q)
    aggregate(totals, q)
  }
  for (const c of companies.values()) c.locations = 0
  totals.locations = 0
  for (const l of data.locations) {
    if (!companies.has(l.companyId)) continue
    companies.get(l.companyId).locations++
    totals.locations++
  }
  for (const { username, queueId } of data.staff) {
    const q = queues.get(queueId)
    if (!q) continue
    for (const target of [q, companies.get(q.companyId), totals]) target.people.add(username)
  }
  const counters = []
  for (const { physical, queueId, companyId: owner, ...counter } of data.counters) {
    const company = companies.get(owner)
    if (!company) continue
    if (!totals.desks.has(physical)) counters.push(counter)
    for (const target of [totals,company,queues.get(queueId)]) target?.desks.set(physical, counter.state)
  }
  return { start, end, step, now, series, totals: { ...finish(totals), companies: companies.size,
    suspended: data.companies.filter(c => c.suspended).length },
    companies: product ? [...companies.values()].map(finish) : [],
    queues: product ? [] : [...queues.values()].map(finish), counters: product ? [] : counters }
}

export function createInsights(repo) {
  return (session, path, body) => {
    if (path === '/api/staff/help') return helpArticles(session)
    if (session.role !== 'product' && (session.role !== 'admin' || !session.companyId)) {
      fail(403, 'Administrator access is required.')
    }
    return repo.read(() => report(repo, session, body))
  }
}
