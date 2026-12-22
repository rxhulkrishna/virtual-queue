import { readState, versionFor } from '../services/revisions.js'

function send(response, event, data = {}) {
  // A slow client can recover from its next snapshot. Never buffer a backlog.
  if (!response.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)) response.destroy()
}

export function createEvents(repo) {
  const groups = new Map()
  let previous = repo.changes()
  let heartbeatAt = Date.now() + 12000
  let checkSessions = false

  function subscribe(response, { queueId, view, expiresAt, tokenHash, state, overviewIds = [] }) {
    const key = JSON.stringify([queueId, ...overviewIds])
    const group = groups.get(key) ?? { queueId, overviewIds, clients: new Set(), deadline: Infinity }
    groups.set(key, group)
    const version = versionFor(state, view)
    const client = { response, view, expiresAt, tokenHash, version }
    group.clients.add(client)
    group.deadline = Math.min(group.deadline, state.deadline)
    response.on('close', () => {
      group.clients.delete(client)
      if (!group.clients.size) groups.delete(key)
    })
    response.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'X-Accel-Buffering': 'no'
    })
    send(response, 'ready', { version })
  }

  function check() {
    if (!groups.size) return
    // One shared change probe checks for local commits and other SQLite connections.
    const current = repo.changes()
    const external = current.external !== previous.external
    const changed = external || current.local !== previous.local
    const now = Math.floor(Date.now() / 1000)
    const heartbeat = Date.now() >= heartbeatAt
    const sessions = new Map()
    for (const group of groups.values()) {
      const refresh = changed || group.deadline <= now
      const versions = new Map()
      if (refresh) {
        const state = readState(repo, group.queueId, now, group.overviewIds)
        if (state) {
          group.deadline = state.deadline
          for (const view of ['staff', 'display', 'ticket']) versions.set(view, versionFor(state, view))
        }
      }
      for (const client of group.clients) {
        const { response, view, tokenHash, expiresAt } = client
        if (tokenHash && (checkSessions || external) && !sessions.has(tokenHash)) {
          sessions.set(tokenHash, repo.session(tokenHash)?.expiresAt > now)
        }
        if (expiresAt <= now || sessions.get(tokenHash) === false || (refresh && !versions.size)) {
          send(response, 'expired')
          response.end()
        } else if (refresh && versions.get(view) !== client.version) {
          client.version = versions.get(view)
          send(response, 'change', { version: client.version })
        } else if (heartbeat && !response.write(': keepalive\n\n')) response.destroy()
      }
    }
    previous = current
    checkSessions = false
    if (heartbeat) heartbeatAt = Date.now() + 12000
  }

  const timer = setInterval(() => {
    try { check() }
    catch {
      // A failed DB read must not advertise a healthy stream.
      for (const group of groups.values()) {
        for (const { response } of group.clients) response.destroy()
      }
    }
  }, 350)
  timer.unref()
  return { subscribe, logout: () => { checkSessions = true }, close: () => clearInterval(timer) }
}
