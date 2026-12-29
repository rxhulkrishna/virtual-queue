import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { openRepository } from '../backend/repositories/tickets.js'

test('normal local startup imports the original pilot once and preserves database changes', async t => {
  const cwd = mkdtempSync(join(tmpdir(), 'queue-local-'))
  mkdirSync(join(cwd, 'data'))
  const database = join(cwd, 'data/queue.sqlite')
  const pilot = join(cwd, 'data/pilot-local.json')
  const env = { ...process.env, PORT: '0' }
  for (const name of ['QUEUE_DB', 'STAFF_KEY', 'QUEUE_PILOT_CONFIG']) delete env[name]
  const username = 'local.clerk'
  const password = randomBytes(24).toString('hex')
  const queue = { id: 'local', company: 'north', location: 'branch', locationLabel: 'Branch', label: 'Reception',
    counters: [{ id: 'window', label: 'Window' }], ticketPrefix: 'R' }
  const repo = openRepository(database)
  try { repo.write(() => repo.provision([queue])) } finally { repo.close() }
  writeFileSync(pilot, JSON.stringify({ queues: [queue], staff: [{ username, password, queues: ['local'] }] }))
  let server
  async function stop() {
    if (server?.kill()) await once(server, 'exit')
  }
  t.after(async () => {
    await stop()
    rmSync(cwd, { recursive: true })
  })
  for (const label of ['Reception', 'Front desk']) {
    server = spawn(process.execPath, [resolve('backend/server.js')], { cwd, env, stdio: ['ignore','pipe','inherit'] })
    const [line] = await once(server.stdout, 'data', { signal: AbortSignal.timeout(5000) })
    const url = line.toString().trim()
    const result = await fetch(url + '/api/staff/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password })
    })
    assert.equal(result.status, 200)
    assert.deepEqual((await result.json()).queues, [{ id: 'local', label, location: 'Branch', ticketPrefix: 'R' }])
    await stop()
    if (label === 'Reception') {
      writeFileSync(pilot, 'unreadable after migration')
      const saved = openRepository(database)
      try {
        saved.write(() => saved.saveQueue('north', { ...queue, label: 'Front desk', counters: ['window'],
          joinCodeRequired: false, allowJoinWhilePaused: false, capacity: null, enabled: true, returnSeconds: null }, queue))
      } finally { saved.close() }
    }
  }
})
