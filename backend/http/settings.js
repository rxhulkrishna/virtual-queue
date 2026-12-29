import { fail } from './errors.js'

const slug = id => typeof id === 'string' && id.length <= 64 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)
const positive = value => Number.isSafeInteger(value) && value > 0

function validateQueue(q) {
  if (typeof q.ticketPrefix !== 'string' || !/^[A-Z]$/.test(q.ticketPrefix)) fail(400, 'Choose a letter from A to Z.')
  if (q.capacity !== null && !positive(q.capacity)) fail(400, 'Use a positive waiting limit or leave it blank.')
  if (q.returnSeconds !== null && (!positive(q.returnSeconds) || q.returnSeconds > 86400)) {
    fail(400, 'Enter a return window between 1 and 86400 seconds.')
  }
  if (![q.joinCodeRequired, q.allowJoinWhilePaused, q.enabled].every(flag => typeof flag === 'boolean')) {
    fail(400, 'Check the queue options.')
  }
  if (!Array.isArray(q.counters) || !q.counters.length || !q.counters.every(slug) ||
      q.counters.length !== new Set(q.counters).size) fail(400, 'Choose at least one counter and list each counter once.')
}

export function settingsChange({ action, value, revision, create = false }) {
  if (action === undefined) return {}
  if (!['company', 'location', 'counter', 'queue'].includes(action) || typeof create !== 'boolean' ||
      !Number.isSafeInteger(revision) || revision < 0 || !value || typeof value.label !== 'string' ||
      !value.label.trim() || value.label.length > 80) fail(400, 'Check the name and settings.')
  const item = { ...value, label: value.label.trim() }
  if (!slug(item.id)) fail(400, 'Use a short ID with lowercase letters, numbers and hyphens.')
  if (action === 'queue') validateQueue(item)
  if (['queue', 'counter'].includes(action) && !slug(item.location)) fail(400, 'Choose a location.')
  return { action, item, revision, create }
}
