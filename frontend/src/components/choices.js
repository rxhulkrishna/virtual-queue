import { icon } from './icons.js'
import { $, show } from '../shared/ui.js'
import { entryRestriction } from '../shared/queueContext.js'

// Retain focused buttons when a live update changes a description.
export function renderChoices(containerId, choices, selectedId, onChooseId) {
  const container = typeof containerId === 'string' ? $(containerId) : containerId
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
      container.closest('dialog')?.close()
      onChooseId(id)
    }
    if (container.children[index] !== button) container.insertBefore(button, container.children[index] || null)
  })
  for (const button of existing.values()) button.remove()
}

export function renderQueuePicker(queues, selected, choose) {
  const branches = new Map()
  let selectedBranch
  for (const item of queues) {
    const key = item.companyId + '/' + item.locationId
    if (!branches.has(key)) branches.set(key, [])
    branches.get(key).push(item)
    if (item.id === selected) selectedBranch = key
  }
  $('staffBranch').disabled = branches.size < 2
  renderChoices('branchChoices', Array.from(branches, ([id, group]) => {
    const open = group.filter(item => !entryRestriction(item)).length
    const waiting = group.reduce((total, item) => total + item.count, 0)
    return { id, label: group[0].location, icon: 'pin',
      description: open + ' of ' + group.length + ' accepting visitors · ' + waiting + ' waiting' }
  }), selectedBranch, id => {
    if (id !== selectedBranch) choose(branches.get(id)[0].id)
  })

  const filter = $('queueSearch').value.trim().toLocaleLowerCase()
  const container = $('queueChoices')
  const existing = new Map(Array.from(container.children, section => [section.dataset.branch, section]))
  let index = 0
  for (const [id, group] of branches) {
    const matches = group.filter(item => [item.label, item.location].some(name => name.toLocaleLowerCase().includes(filter)))
    if (!matches.length) continue
    let section = existing.get(id)
    if (!section) {
      section = document.createElement('section')
      section.dataset.branch = id
      const heading = document.createElement('h3')
      heading.textContent = group[0].location
      const options = document.createElement('div')
      options.className = 'options'
      section.append(heading, options)
    }
    existing.delete(id)
    if (container.children[index] !== section) container.insertBefore(section, container.children[index] || null)
    index++
    renderChoices(section.lastChild, matches.map(item => ({
      id: item.id, label: item.label, icon: 'ticket',
      description: item.count + ' waiting · ' + (entryRestriction(item)?.label || 'Open')
    })), selected, choose)
  }
  for (const section of existing.values()) section.remove()
  $('queueNoMatch').hidden = index > 0
}
