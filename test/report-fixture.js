import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { fixture } from './fixture.js'

export const secret = () => randomBytes(32).toString('hex')
export async function reporting() {
  const password = secret()
  const pilot = {
    queues: ['sales', 'returns', 'other'].map(id => ({
      id, company: id === 'other' ? 'south' : 'north', location: 'central', locationLabel: 'Central Branch',
      label: id === 'sales' ? '=Sales' : id, counters: [{ id: 'desk', label: 'Counter 1' }]
    })),
    staff: [{ username: 'clerk', password, queues: ['sales', 'returns'] }]
  }
  const app = await fixture({ QUEUE_PILOT_CONFIG: JSON.stringify(pilot), STAFF_KEY: '' })
  try {
    const url = await app.start()
    async function post(path, body, token, status = 200) {
      const response = await fetch(url + '/api/' + path, {
        method: 'POST', body: JSON.stringify(body),
        headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) }
      })
      const data = await response.json()
      assert.equal(response.status, status, path + ' ' + (data.error || ''))
      return data
    }
    const login = async username => (await post('staff/login', { username, password })).token
    const token = new URL(readFileSync(app.database + '.admin-setup.txt', 'utf8').trim()).hash.slice(1)
    await post('admin/bootstrap', { username: 'owner', token, password })
    const owner = await login('owner')
    const { revision } = await post('admin/platform', {}, owner)
    const invite = await post('admin/platform', { action: 'admin', companyId: 'north', username: 'manager', revision }, owner)
    await post('setup', { token: invite.setupToken, password })
    const admin = await login('manager')
    const staff = await login('clerk')
    const now = Math.floor(Date.now() / 1000)
    function seed(count, start = 1) {
      const db = new DatabaseSync(app.database)
      try {
        const insert = db.prepare(`INSERT INTO tickets(request_hash,source,status,queueId,position,number,joinedAt,calledAt,arrivedAt,resolvedAt)
          VALUES (?,'walk-in','completed','sales',?,?,?,?,?,?)`)
        for (let n = start; n < start + count; n++) {
          const end = now - 600 * n
          insert.run(secret(), n, n, end - 360, end - 240, end - 180, end)
        }
      } finally { db.close() }
    }
    return { ...app, url, admin, staff, owner, post, seed, now, password }
  } catch (error) {
    await app.close()
    throw error
  }
}
