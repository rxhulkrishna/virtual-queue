import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { randomUUID } from 'node:crypto'

export async function fixture(env = {}) {
  const dir = mkdtempSync(tmpdir() + '/queue-')
  const key = randomUUID()
  const database = dir + '/test.db'
  const children = []
  async function start() {
    const child = spawn(process.execPath, ['backend/server.js'], {
      env: { ...process.env, QUEUE_MAIL_KEY: '', QUEUE_MAIL_FROM: '', QUEUE_DB: database, PORT: '0', STAFF_KEY: key, ...env },
      stdio: ['ignore','pipe','inherit']
    })
    children.push(child)
    const [line] = await once(child.stdout, 'data', { signal: AbortSignal.timeout(5000) })
    return line.toString().trim()
  }
  async function stop() {
    await Promise.all(children.splice(0).map(async child => {
      if (child.kill()) await once(child, 'exit')
    }))
  }
  return { key, database, start, stop, async close() { await stop(); rmSync(dir, {recursive:true}) } }
}
