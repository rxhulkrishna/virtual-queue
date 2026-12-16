import { $, show } from '../shared/ui.js'
import { label } from '../shared/tickets.js'

export function mountQueueStats(containerId, countId, currentId) {
  const container = $(containerId)
  const stats = $('queueStats').content.cloneNode(true)
  stats.querySelector('[data-count]').id = countId
  const serving = stats.querySelector('.metric-serving')
  if (currentId) serving.querySelector('[data-current]').id = currentId
  else serving.remove()
  if (containerId === 'homeStats') stats.prepend(serving)
  container.replaceChildren(stats)

  // The staff dashboard already announces actions through its receipt.
  if (containerId === 'homeStats') {
    container.setAttribute('aria-live', 'polite')
    container.setAttribute('aria-atomic', 'true')
  }

  return ({ count, current }) => {
    show(countId, count)
    if (currentId) show(currentId, label(current))
  }
}
