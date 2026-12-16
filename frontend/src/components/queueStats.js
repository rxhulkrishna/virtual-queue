import { $, show } from '../shared/ui.js'
import { label } from '../shared/tickets.js'

export function mountQueueStats(containerId, countId, currentId) {
  const stats = $('queueStats').content.cloneNode(true)
  stats.querySelector('[data-count]').id = countId
  stats.querySelector('[data-current]').id = currentId
  $(containerId).replaceChildren(stats)

  return ({ count, current }) => {
    show(countId, count)
    show(currentId, label(current))
  }
}
