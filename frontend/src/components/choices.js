import { icon } from './icons.js'
import { $ } from '../shared/ui.js'

// Retain focused buttons while the dashboard polls for status updates.
export function renderChoices(containerId, choices, selectedId, onChooseId) {
  const container = $(containerId)
  const existing = new Map(Array.from(container.children, button => [button.dataset.choice, button]))
  choices.forEach(({ id, label, description, icon: symbol, disabled = false }, index) => {
    let button = existing.get(id)
    if (!button) {
      button = document.createElement('button')
      button.type = 'button'
      button.className = 'choice'
      button.dataset.choice = id
      const text = document.createElement('span')
      text.className = 'grow'
      text.append(document.createElement('span'), document.createElement('small'))
      button.append(icon(symbol, 19), text)
      if (selectedId != null) button.append(icon('check'))
    }
    existing.delete(id)
    const text = button.querySelector('.grow')
    if (text.firstChild.textContent !== label) text.firstChild.textContent = label
    if (text.lastChild.textContent !== (description || '')) text.lastChild.textContent = description || ''
    button.disabled = disabled
    if (selectedId != null) button.setAttribute('aria-pressed', String(id === selectedId))
    button.onclick = () => {
      container.closest('dialog').close()
      onChooseId(id)
    }
    if (container.children[index] !== button) container.insertBefore(button, container.children[index] || null)
  })
  for (const button of existing.values()) button.remove()
}
