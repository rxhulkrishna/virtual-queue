import { choicePicker } from './choices.js'
import { icon } from './icons.js'

const number = value => value == null ? '—' : value.toLocaleString()
const formatTime = seconds => new Date(seconds * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
const formatDay = seconds => new Date(seconds * 1000).toLocaleDateString([], { month: 'short', day: 'numeric' })
function duration(seconds) {
  if (seconds == null) return '—'
  if (seconds < 60) return Math.round(seconds) + ' sec'
  const minutes = Math.round(seconds / 60)
  return minutes < 60 ? minutes + ' min' : Math.floor(minutes / 60) + 'h ' + minutes % 60 + 'm'
}

function element(tag, className, value) {
  const node = document.createElement(tag)
  node.className = className
  if (value != null) node.textContent = value
  return node
}

function control(title, handler, symbol) {
  const node = element('button', symbol ? 'icon' : 'textbtn', symbol ? '' : title)
  node.type = 'button'
  node.onclick = handler
  if (symbol) {
    node.setAttribute('aria-label', title)
    node.append(icon(symbol))
  }
  return node
}

export function paginate(container, items, size, draw) {
  let index = 0
  const footer = element('div', 'row pageControls')
  const previous = control('Previous page', () => update(index - 1), 'left')
  const next = control('Next page', () => update(index + 1), 'right')
  const description = element('span', '')
  description.setAttribute('aria-live', 'polite')
  footer.append(description, previous, next)
  container.after(footer)
  function update(value) {
    const count = size()
    index = Math.min(Math.max(0, value), Math.max(0, Math.ceil(items.length / count) - 1))
    const first = index * count
    const end = Math.min(items.length, first + count)
    draw(items.slice(first, end))
    footer.hidden = count >= items.length
    previous.disabled = index === 0
    next.disabled = end === items.length
    description.textContent = [first + 1, end].join('–') + ' of ' + items.length
  }
  update(0)
  return () => update(index)
}

function table(host, title, columns, rows, size, empty) {
  const head = element('div', 'row between tableTop')
  if (typeof title === 'string') head.append(element('h2', '', title))
  else head.append(title)
  host.append(head)
  if (!rows.length) {
    host.append(element('p', 'reportEmpty', empty))
    return
  }
  const grid = element('table', 'reportGrid')
  const line = grid.createTHead().insertRow()
  for (const [label] of columns) line.append(element('th', '', label))
  const body = grid.createTBody()
  host.append(grid)
  const adjust = paginate(grid, rows, size, items => {
    body.replaceChildren()
    for (const row of items) {
      const tr = body.insertRow()
      for (const [label, cell] of columns) {
        const td = tr.insertCell()
        td.dataset.label = label
        const content = cell(row)
        if (content instanceof Node) td.append(content)
        else {
          td.textContent = content ?? '—'
          td.title = td.textContent
        }
      }
    }
  })
  head.append(grid.nextElementSibling)
  const observer = new ResizeObserver(() => {
    if (!host.isConnected) return observer.disconnect()
    adjust()
  })
  observer.observe(host)
}

function measures(values) {
  const list = element('dl', 'measurements panel')
  for (const [label, value, detail] of values) {
    const block = element('div', 'measure')
    block.append(element('dt', '', label), element('dd', '', value))
    if (detail) block.append(element('dd', 'measureDetail', detail))
    list.append(block)
  }
  return list
}

function chart(data, range, reports) {
  const block = element('section', 'volume panel')
  const top = element('div', 'row between wrap')
  const first = new Date(range.start * 1000)
  const last = new Date((range.end - 1) * 1000)
  const year = first.getFullYear() === new Date().getFullYear() && first.getFullYear() === last.getFullYear() ? undefined : 'numeric'
  const dates = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year }).formatRange(first, last)
  const heading = element('h2', '', reports ? 'Ticket activity · ' + dates : 'Today’s ticket activity')
  const legend = element('div', 'row volumeLegend')
  legend.append(element('span', '', 'Issued ' + number(data.totals.issued)), element('span', '', 'Completed ' + number(data.totals.completed)))
  top.append(heading, legend)
  block.append(top)
  const max = Math.max(0, ...data.series.flatMap(row => [row.issued, row.completed]))
  if (!max) {
    block.append(element('p', 'reportEmpty', 'No tickets issued or completed in this period.'))
    return block
  }
  const hourly = range.end - range.start <= 172800
  const points = data.series
  const plot = element('div', 'volumePlot')
  const ceiling = Math.ceil(max / 2) * 2
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', '0 0 1000 100')
  svg.setAttribute('preserveAspectRatio', 'none')
  svg.setAttribute('aria-hidden', 'true')
  const width = 1000 / points.length
  for (const [index, row] of points.entries()) {
    for (const [j, key] of ['issued', 'completed'].entries()) {
      const rect = document.createElementNS(svg.namespaceURI, 'rect')
      const height = row[key] / ceiling * 100
      for (const [name, value] of Object.entries({
        x: (index + (j ? .51 : .17)) * width, y: 100 - height, width: .32 * width, height,
        fill: j ? '#087456' : '#2554dc'
      })) rect.setAttribute(name, value)
      svg.append(rect)
    }
  }
  const y = element('div', 'volumeY')
  for (const tick of [ceiling, ceiling / 2, 0]) y.append(element('span', '', number(tick)))
  const x = element('div', 'volumeX')
  const label = row => hourly ? formatTime(row.at) : formatDay(row.at)
  const ticks = Math.min(points.length, 5)
  for (let i = 0; i < ticks; i++) {
    const index = Math.round(i / Math.max(ticks - 1, 1) * (points.length - 1))
    x.append(element('span', '', label(points[index])))
  }
  plot.append(y, svg, x)
  const detail = element('div', 'volumeValues')
  const units = hourly ? 'hour' : 'day'
  const picker = element('button', '')
  const peak = points.reduce((best, row, i) => row.issued > points[best].issued ? i : best, 0)
  choicePicker(picker, 'View counts by ' + units, 'clock', points.map((row, index) => ({
    id: String(index), label: (hourly ? formatDay(row.at) + ', ' : '') + label(row)
  })), String(peak))
  const text = element('span', '')
  picker.onchange = () => {
    const row = points[Number(picker.value)]
    text.textContent = number(row.issued) + ' issued · ' + number(row.completed) + ' completed'
  }
  picker.onchange()
  detail.append(picker, text)
  block.append(plot, detail)
  return block
}

function breakdown(totals, reports, product) {
  const block = element('section', 'breakdown panel')
  const values = reports
    ? [['Walk-ins',number(totals.walkIns)], ['Missed',number(totals.missed)],
      ['Cancelled',number(totals.cancelled)], ['Deferred',number(totals.deferred)]]
    : product ? [['Waiting',number(totals.waiting)], ['In service',number(totals.serving)],
      ['Counters available',number(totals.available) + ' of ' + number(totals.counters)], ['Full queues',number(totals.full)]]
      : [['Average wait',duration(totals.avgWait)], ['Average service',duration(totals.avgService)],
        ['Walk-ins',number(totals.walkIns)], ['Missed',number(totals.missed)]]
  block.append(element('h2', '', reports ? 'Visit details' : product ? 'Live operations' : 'Today’s visits'))
  for (const [key, value] of values) {
    const row = element('div', 'row between')
    row.append(element('p', '', key), element('strong', '', value))
    block.append(row)
  }
  return block
}

function rowsFor(reports) {
  if (innerWidth < 900) return 4
  const fixed = reports ? 680 : 601
  return Math.max(2, Math.min(12, Math.floor((innerHeight - fixed) / 39)))
}

export function renderInsights(host, data, { product, reports, range, select, background }) {
  if (background && host.contains(document.activeElement)) return
  const t = data.totals
  const stats = reports ? [
    ['Tickets issued', number(t.issued)], ['Completed', number(t.completed)],
    ['Average wait', duration(t.avgWait)], ['Average service', duration(t.avgService)]
  ] : product ? [
    ['Companies', number(t.companies), number(t.suspended) + ' suspended'],
    ['Locations', number(t.locations)], ['Active queues',number(t.activeQueues)], ['Staff accounts',number(t.staff)]
  ] : [
    ['Waiting', number(t.waiting), 'Longest wait ' + duration(t.longestWait)],
    ['Called', number(t.called)], ['In service', number(t.serving)],
    ['Available counters',number(t.available) + ' / ' + number(t.counters)]
  ]
  const graph = element('div', 'insightCharts')
  graph.append(chart(data, range, reports), breakdown(t, reports, product))
  const detail = element('section', 'panel summaryRows')
  const list = product ? data.companies : data.queues
  const title = element('div', 'row wrap')
  const count = key => row => number(row[key])
  const entries = [[product ? 'Company' : 'Queue', row => row.label], ...(product ? [] : [['Location', row => row.location]])]
  const totals = [['Issued', count('issued')], ['Completed', count('completed')]]
  const reportColumns = [...totals, ['Missed', count('missed')], ['Avg. wait', row => duration(row.avgWait)], ['Avg. service', row => duration(row.avgService)]]
  const live = product ? [['Locations', count('locations')], ['Active queues', count('activeQueues')], ['Staff', count('staff')],
    ['Status', row => row.suspended ? 'Suspended' : 'Active']] :
    [['Waiting',count('waiting')], ['Called',count('called')], ['In service',count('serving')], ['Oldest wait',row => duration(row.longestWait)]]
  function draw(counters) {
    detail.replaceChildren()
    const name = product ? 'Companies' : counters ? 'Counters' : 'Queues'
    title.replaceChildren(element('h2', '', name))
    if (!reports && !product) title.append(control(counters ? 'Show queues' : 'Show counters', () => draw(!counters)))
    if (!reports) title.append(control('View report', () => select('reports')))
    const cols = counters ? [['Counter',row => row.label], ['Location',row => row.location], ['Status',row => row.state]] :
      [...entries, ...(reports ? reportColumns : live)]
    detail.dataset.view = name
    table(detail, title, cols, counters ? data.counters : list, () => rowsFor(reports),
      'No ' + name.toLowerCase() + ' to show.')
  }
  draw(background && host.querySelector('[data-view="Counters"]'))
  host.replaceChildren(measures(stats), graph, detail)
}

export function renderAudit(host, events) {
  const section = element('section', 'panel summaryRows auditRows')
  table(section, 'Recent actions', [
    ['When', row => formatDay(row.at) + ', ' + formatTime(row.at)],
    ['Account', row => row.actor || 'System'],
    ['Action', row => row.action.replaceAll(/[_.-]/g, ' ')],
    ['Target', row => row.target], ['Company', row => row.companyId]
  ], events, () => Math.max(4, Math.floor((innerHeight - 300) / 45)), 'No actions recorded yet.')
  host.replaceChildren(section)
}

const fields = ['issued','completed','missed','cancelled','walkIns','deferred','avgWait','avgService','waiting','called','serving','longestWait']
function cell(value) {
  let text = String(value ?? '')
  if (/^[\s\u0000-\u001f]*[=+@-]/.test(text)) text = "'" + text
  return '"' + text.replaceAll('"', '""') + '"'
}

export function downloadReport(data, product, range) {
  const entries = product ? data.companies : data.queues
  const header = ['Start (UTC)', 'End exclusive (UTC)', product ? 'Company' : 'Queue', 'ID', ...(product ? [] : ['Location']),
    'Issued','Completed','Missed','Cancelled','Walk-ins','Deferred','Average wait (s)','Average service (s)',
    'Waiting now','Called now','Serving now','Longest current wait (s)']
  const iso = value => new Date(value * 1000).toISOString()
  const rows = entries.map(item => [
    iso(range.start), iso(range.end), item.label, item.id, ...(product ? [] : [item.location]), ...fields.map(key => item[key])
  ])
  const csv = [header, ...rows].map(row => row.map(cell).join(',')).join('\r\n')
  const url = URL.createObjectURL(new Blob(['\ufeff', csv], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = 'queue-report-' + iso(range.start).slice(0, 10) + '.csv'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
