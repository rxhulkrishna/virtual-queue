import { choicePicker } from '../components/choices.js'
import { api } from '../api/api.js'
import { icon } from '../components/icons.js'
import { renderInsights, renderAudit, downloadReport } from '../components/insights.js'
import { $, show } from '../shared/ui.js'

const sections = {
  overview: ['Overview', 'dashboard'],
  companies: ['Companies', 'public'],
  locations: ['Locations', 'pin'],
  queues: ['Queues', 'ticket'],
  counters: ['Counters', 'counter'],
  staff: ['Staff', 'person'],
  reports: ['Reports', 'filter'],
  activity: ['Activity log', 'clock'],
  setup: ['Setup guide', 'check']
}

function reportRange(period) {
  const start = new Date()
  start.setHours(0, 0, 0, 0)
  const end = new Date(start)
  end.setDate(end.getDate() + 1)
  if (period === 'custom') {
    start.setTime(Date.parse($('reportStart').value + 'T00:00:00'))
    end.setTime(Date.parse($('reportEnd').value + 'T00:00:00'))
    end.setDate(end.getDate() + 1)
  } else if (period === 'yesterday') {
    end.setTime(start.getTime())
    start.setDate(start.getDate() - 1)
  } else start.setDate(start.getDate() - Number(period) + 1)
  if (!(end > start) || end - start > 366 * 86400000) throw Error('Choose a date range of 1 to 366 days.')
  return { start: start.getTime() / 1000, end: end.getTime() / 1000 }
}

function shell(product, onSelect) {
  const wrapper = document.createElement('div')
  wrapper.className = 'adminShell'
  wrapper.innerHTML = `
    <aside class="adminSide">
      <div class="orgName" id="orgName"></div>
      <nav id="sectionNav" aria-label="Administration"></nav>
      <button id="mobileSection"></button>
    </aside>
    <div class="adminBody">
      <section id="insights" hidden>
        <div class="row between wrap heading">
          <h1 id="insightsTitle" tabindex="-1">Overview</h1>
          <div class="row wrap">
            <span id="asOf"></span>
            <button class="icon" id="refreshInsights" aria-label="Refresh data" title="Refresh data"></button>
            <button class="btn" id="downloadReport" hidden>Export CSV</button>
          </div>
        </div>
        <div class="row wrap reportFilters" id="reportFilters" hidden>
          <button id="reportPeriod"></button>
          <button id="reportScope" hidden></button>
          <button id="reportQueue" hidden></button>
          <div id="customDates" class="row wrap" hidden>
            <label class="row"><span>From</span><input required id="reportStart" type="date"></label>
            <label class="row"><span>To</span><input required id="reportEnd" type="date"></label>
          </div>
        </div>
        <p id="reportMessage" role="status"></p>
        <div id="reportData"></div>
      </section>
    </div>`
  const nav = wrapper.querySelector('#sectionNav')
  for (const [id, [title, symbol]] of Object.entries(sections)) {
    if (product ? !['overview','companies','reports','activity'].includes(id) : id === 'companies') continue
    const button = document.createElement('button')
    button.className = 'row'
    button.dataset.section = id
    button.append(icon(symbol), title)
    button.onclick = () => onSelect(id)
    nav.append(button)
  }
  if (!product) {
    const help = document.createElement('a')
    help.className = 'row helpLink'
    help.href = '/help'
    help.append(icon('help'), 'Help center')
    wrapper.querySelector('aside').append(help)
  }
  wrapper.querySelector('#refreshInsights').append(icon('reset'))
  return wrapper
}

export function mountConsole({ session, content, empty, onSection }) {
  const product = session.role === 'product'
  const staffKey = { username: session.username }
  const initial = empty ? (product ? 'companies' : 'setup') : 'overview'
  const wrapper = shell(product, select)
  const body = wrapper.querySelector('.adminBody')
  if (product) {
    const companies = document.createElement('section')
    companies.dataset.pane = 'companies'
    companies.append(...content.children)
    body.append(companies)
  } else body.append(...content.children)
  content.append(wrapper)
  document.body.classList.add('withAdmin')
  const nav = $('sectionNav')
  const tabs = [...nav.children]
  const period = $('reportPeriod')
  const scope = $('reportScope')
  const queue = $('reportQueue')
  const mobile = $('mobileSection')
  const setMobile = choicePicker(mobile, 'Go to section', 'dashboard', tabs.map(tab => ({
    id: tab.dataset.section, label: tab.textContent, icon: sections[tab.dataset.section][1]
  })))
  mobile.onchange = () => select(mobile.value)
  choicePicker(period, 'Choose a date range', 'clock', [
    { id: '1', label: 'Today' }, { id: 'yesterday', label: 'Yesterday' },
    { id: '7', label: 'Last 7 days' }, { id: '30', label: 'Last 30 days' },
    { id: 'custom', label: 'Custom dates' }
  ], '7')
  let page, request = 0, dateRange, catalogue

  function applyScope() {
    if (product) return
    const rows = catalogue.queues.filter(row => !scope.value || row.locationId === scope.value)
    choicePicker(queue, 'Choose a queue', 'ticket', [
      { id: '', label: 'All queues' },
      ...rows.map(row => ({ id: row.id, label: scope.value ? row.label : row.location + ' · ' + row.label }))
    ])
    queue.hidden = false
  }

  async function refresh(background = false) {
    const version = ++request
    const reports = page === 'reports'
    const audit = page === 'activity'
    const areas = $('reportData')
    if (!background) {
      show('reportMessage', 'Loading…')
      areas.replaceChildren()
      $('downloadReport').disabled = true
      show('asOf', '')
    }
    try {
      if (audit) {
        const result = await api.audit(staffKey)
        if (version !== request) return
        renderAudit(areas, result.events)
      } else {
        const range = reportRange(reports ? period.value : '1')
        const filters = { ...range }
        if (reports && scope.value) filters[product ? 'companyId' : 'location'] = scope.value
        if (reports && queue.value) filters.queue = queue.value
        const data = await api.insights(staffKey, filters)
        if (version !== request) return
        if (reports && !filters.location && !filters.queue && !filters.companyId) {
          catalogue = data
          const locations = new Map(data.queues.map(row => [row.locationId, row.location]))
          const list = product ? data.companies : [...locations].map(([id, label]) => ({ id, label }))
          choicePicker(scope, product ? 'Choose a company' : 'Choose a location', product ? 'dashboard' : 'pin', [
            { id: '', label: product ? 'All companies' : 'All locations' },
            ...list.map(({ id, label }) => ({ id, label }))
          ])
          scope.hidden = false
          applyScope()
        }
        if (reports) dateRange = range
        renderInsights(areas, data, { product, reports, range, select, background })
        $('downloadReport').onclick = () => downloadReport(data, product, range)
        $('downloadReport').disabled = false
      }
      show('reportMessage', '')
      show('asOf', 'Updated ' + new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }))
    } catch (error) {
      if (version !== request) return
      if ([401,403].includes(error.status)) return location.replace(product ? '/admin' : '/staff')
      show('reportMessage', error.message)
    }
  }

  function select(section, remember = true) {
    request++
    page = tabs.some(tab => tab.dataset.section === section) ? section : initial
    for (const tab of tabs) {
      if (tab.dataset.section === page) tab.setAttribute('aria-current', 'page')
      else tab.removeAttribute('aria-current')
    }
    setMobile(page)
    for (const pane of body.querySelectorAll(':scope > [data-pane]')) {
      pane.hidden = !pane.dataset.pane.split(' ').includes(page)
    }
    const url = new URL(location.href)
    if (remember && (url.searchParams.get('section') !== page || (product && url.searchParams.has('company')))) {
      if (product) url.searchParams.delete('company')
      url.searchParams.set('section', page)
      history.pushState(null, '', url)
    }
    const title = sections[page][0]
    document.title = title + ' · Virtual Queue'
    $('insights').hidden = !['overview','reports','activity'].includes(page)
    if (!$('insights').hidden) {
      show('insightsTitle', title)
      $('reportFilters').hidden = $('downloadReport').hidden = page !== 'reports'
      void refresh()
    }
    onSection?.(page)
    if (remember) {
      const heading = body.querySelector(':scope > section:not([hidden]) h1')
      if (heading) {
        heading.tabIndex = -1
        heading.focus({ preventScroll: true })
      }
      window.scrollTo(0, 0)
    }
  }

  if (product) show('orgName', 'Product admin')
  $('refreshInsights').onclick = () => refresh()
  $('reportStart').onchange = $('reportEnd').onchange = queue.onchange = () => refresh()
  period.onchange = () => {
    $('customDates').hidden = period.value !== 'custom'
    if (period.value === 'custom') {
      const bounds = dateRange || reportRange('7')
      const local = time => new Date(time * 1000 - new Date(time * 1000).getTimezoneOffset() * 60000).toISOString().slice(0,10)
      $('reportStart').value = local(bounds.start)
      $('reportEnd').value = local(bounds.end - 1)
    }
    void refresh()
  }
  scope.onchange = () => {
    queue.value = ''
    applyScope()
    void refresh()
  }
  function fromAddress() {
    if (product) document.querySelector('dialog[open]')?.close()
    select(new URL(location.href).searchParams.get('section'), false)
  }
  window.addEventListener('popstate', fromAddress)
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && !$('insights').hidden) void refresh(true)
  })
  setInterval(() => {
    if (!document.hidden && page === 'overview' && !document.querySelector('dialog[open]')) void refresh(true)
  }, 60000)
  fromAddress()
  return select
}
