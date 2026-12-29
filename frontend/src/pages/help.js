import { api } from '../api/api.js'
import { $, show } from '../shared/ui.js'

export function mountHelp() {
  let guides = [], expiry, generation = 0
  function element(tag, text) {
    const node = document.createElement(tag)
    node.textContent = text
    return node
  }
  function link(article) {
    const a = element('a', article.title)
    a.href = '#' + article.id
    if (article.id === (location.hash.slice(1) || guides[0]?.id)) a.setAttribute('aria-current', 'page')
    return a
  }
  function index() {
    const words = $('helpSearch').value.toLowerCase().trim().split(/\s+/)
    const list = $('manualIndex')
    list.replaceChildren()
    let group
    for (const guide of guides) {
      const content = [guide.category, guide.title, guide.intro, ...guide.steps].join(' ').toLowerCase()
      if (!words.every(word => content.includes(word))) continue
      if (group !== guide.category) list.append(element('h3', group = guide.category))
      list.append(link(guide))
    }
    if (!list.childElementCount) list.append(element('p', 'No matching guides. Try a shorter search.'))
  }
  function read(focus = false) {
    const current = guides.find(item => item.id === location.hash.slice(1)) || guides[0]
    if (!current) return
    index()
    show('articleCategory', current.category)
    show('articleTitle', current.title)
    const steps = document.createElement('ol')
    steps.append(...current.steps.map(step => element('li', step)))
    $('articleContent').replaceChildren(element('p', current.intro), steps)
    const next = guides[(guides.indexOf(current) + 1) % guides.length]
    $('helpRelated').replaceChildren(element('span', 'Next guide'), link(next))
    $('articleTitle').parentElement.scrollTop = 0
    if (focus) $('articleTitle').focus()
  }
  function clear() {
    generation++
    clearTimeout(expiry)
    guides = []
    $('helpContents').hidden = true
    $('helpLoading').hidden = false
    for (const id of ['manualIndex','articleContent','articleTitle','articleCategory','helpRelated']) $(id).replaceChildren()
  }
  async function load() {
    clear()
    const current = generation
    try {
      const profile = await api.profile()
      const data = await api.help(profile)
      if (current !== generation) return
      guides = data.articles
      const admin = profile.role === 'admin'
      $('helpBack').href = admin ? '/settings' : '/staff'
      show('helpBack', admin ? 'Company dashboard' : 'Staff dashboard')
      $('helpLoading').hidden = true
      $('helpContents').hidden = false
      expiry = setTimeout(load, Math.max(1000, profile.expiresAt * 1000 - Date.now()))
      read()
    } catch (error) {
      if (current !== generation) return
      const denied = [401,403].includes(error.status)
      const action = element('a', denied ? 'Sign in with a staff or company administrator account' : 'Try again')
      action.href = denied ? '/staff' : '/help'
      $('helpLoading').replaceChildren(denied ? '' : error.message + ' ', action)
    }
  }
  $('printGuide').onclick = () => window.print()
  $('helpSearch').oninput = index
  window.addEventListener('hashchange', () => read(true))
  document.addEventListener('visibilitychange', () => document.hidden ? clear() : load())
  window.addEventListener('pagehide', clear)
  load()
}
