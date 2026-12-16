import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { fixture } from './fixture.js'

test('two servers share FIFO, retry keys, access limits and durable state', async t => {
  const f = await fixture()
  t.after(() => f.close())
  let urls = await Promise.all([f.start(), f.start()])
  const post = async (path, body={}, staff=false, i=0, status=200) => {
    const response = await fetch(urls[i%urls.length] + '/api/' + path, {
      method:'POST', headers:{'Content-Type':'application/json', ...(staff && {Authorization:'Bearer '+f.key})},
      body:JSON.stringify(body)
    })
    assert.equal(response.status, status)
    return response.json()
  }
  const race = fn => Promise.all(Array.from({length:12}, (_, i) => fn(i)))
  const visitor = {key:randomBytes(32).toString('hex')}
  const walk = {key:randomBytes(32).toString('hex')}
  for (const path of ['staff/queue','staff/walk-in','staff/call']) await post(path, {}, false, 0, 401)
  const joins = await race(i => post('join', visitor, false, i))
  assert.ok(joins.every(r => r.id === 1))
  const walks = await race(i => post('staff/walk-in', walk, true, i))
  assert.ok(walks.every(r => r.id === 2))
  await post('ticket', walk, false, 0, 404)
  await post('ticket', {key:'a'.repeat(64)}, false, 0, 404)
  await post('staff/call', {head:2}, true, 0, 409)
  const calls = await race(i => post('staff/call', {head:1}, true, i))
  assert.ok(calls.every(r => r.id === 1))
  assert.deepEqual(await post('queue'), {count:1,current:1})
  await f.stop()
  urls = [await f.start()]
  assert.deepEqual(await post('ticket', {...visitor,id:2}), {id:1,status:'called',ahead:0,current:1})
  assert.deepEqual(await post('staff/queue', {}, true), {current:1,waiting:[{id:2,source:'walk-in'}]})
})
