const MINUTE = 60
const SAMPLE_WINDOW = 7 * 24 * 60 * MINUTE
const MIN_SAMPLES = 8
const MAX_WAIT_MINUTES = 120

function timeToCall(ahead, counters, duration, now) {
  const availability = counters.map(counter => counter.calledAt === null
    ? 0 : Math.max(0, duration - (now - counter.calledAt)))
  availability.sort((first, second) => first - second)
  return availability[ahead % counters.length] + Math.floor(ahead / counters.length) * duration
}

export function waitEstimate(repo, queue, ahead, now) {
  if (queue.paused || queue.enabled === 0) return null
  const counters = repo.counters(queue.id).filter(counter => !counter.paused)
  if (!counters.length || counters.some(counter => counter.busy && counter.active === null)) return null

  const samples = repo.completedVisitDurations(queue.id, now - SAMPLE_WINDOW, now)
  if (samples.length < MIN_SAMPLES) return null
  samples.sort((first, second) => first - second)
  const lower = samples[Math.floor((samples.length - 1) * 0.2)]
  const upper = samples[Math.ceil((samples.length - 1) * 0.8)]
  if (upper > lower * 4 || counters.some(counter =>
    counter.calledAt !== null && now - counter.calledAt >= upper + MINUTE)) return null

  const minMinutes = Math.floor(timeToCall(ahead, counters, lower, now) / MINUTE)
  // Allow a minute between visits for the operator to call again.
  const maxMinutes = Math.max(1, Math.ceil(timeToCall(ahead, counters, upper + MINUTE, now) / MINUTE))
  if (maxMinutes > MAX_WAIT_MINUTES) return null
  return { minMinutes, maxMinutes }
}
