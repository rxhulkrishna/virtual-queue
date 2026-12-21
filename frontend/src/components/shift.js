import { $, show } from '../shared/ui.js'

const clock = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })

export function renderShift(data) {
  for (const prefix of ['shift', 'detail']) {
    show(prefix + 'Completed', data?.completed ?? '—')
    show(prefix + 'Missed', data?.missed ?? '—')
    show(prefix + 'WalkIns', data?.walkIns ?? '—')
  }
  show('shiftInterventions', data?.interventions ?? '—')

  const chart = $('shiftChart')
  if (!data?.completedByHour?.length) {
    chart.replaceChildren()
    return
  }
  const values = data.completedByHour
  const high = Math.max(1, ...values)
  const plot = document.createElement('div')
  plot.className = 'plot'
  plot.classList.toggle('is-empty', data.completed === 0)
  plot.setAttribute('role', 'img')
  const labels = document.createElement('div')
  labels.className = 'labels'
  labels.setAttribute('aria-hidden', 'true')
  const time = index => clock.format((data.start + index * 3600) * 1000)
  const descriptions = []
  values.forEach((value, index) => {
    const bar = document.createElement('div')
    bar.className = 'slot'
    bar.style.height = (value / high * 98) + '%'
    bar.title = time(index) + '–' + time(index + 1) + ', ' + value + ' completed'
    descriptions.push(bar.title)
    plot.append(bar)
  })
  plot.setAttribute('aria-label', descriptions.join('. '))
  for (const text of [time(0), time(2), time(5), 'Now']) {
    const label = document.createElement('span')
    label.textContent = text
    labels.append(label)
  }
  chart.replaceChildren(plot, labels)
}
