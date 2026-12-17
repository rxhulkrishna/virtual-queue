import { randomUUID } from 'node:crypto'

export function pushQueries(db) {
  const get = (sql, ...args) => db.prepare(sql).get(...args)
  const run = (sql, ...args) => db.prepare(sql).run(...args)
  const all = (sql, ...args) => db.prepare(sql).all(...args)

  const due = `sendAt<=? AND attempts<3 AND sendBy>? AND expiresAt>?`

  return {
    hasPushSubscription: (id, now) => Boolean(get('SELECT 1 FROM ticket_push_subscriptions WHERE ticketId=? AND expiresAt>?', id, now)),
    savePushSubscription(id, { endpoint, p256dh, auth, expiresAt }, now) {
      return Boolean(get(`INSERT INTO ticket_push_subscriptions(ticketId,endpoint,p256dh,auth,expiresAt) VALUES (?,?,?,?,?)
        ON CONFLICT(ticketId) DO UPDATE SET endpoint=excluded.endpoint,p256dh=excluded.p256dh,auth=excluded.auth,
          expiresAt=excluded.expiresAt,messageId=NULL,sendAt=NULL,sendBy=NULL,attempts=0
        WHERE endpoint<>excluded.endpoint OR p256dh<>excluded.p256dh OR auth<>excluded.auth OR ticket_push_subscriptions.expiresAt<=?
        RETURNING ticketId`, id, endpoint, p256dh, auth, expiresAt, now))
    },
    removePushSubscription: id => run('DELETE FROM ticket_push_subscriptions WHERE ticketId=?', id),
    purgePushSubscriptions: now => run('DELETE FROM ticket_push_subscriptions WHERE expiresAt<=?', now),
    schedulePush(id, now, deadline) {
      run(`UPDATE ticket_push_subscriptions SET messageId=?,sendAt=?,sendBy=?,attempts=0
        WHERE ticketId=? AND expiresAt>?`, randomUUID(), now, deadline, id, now)
    },
    hasPendingPush: now => Boolean(get(`SELECT 1 FROM ticket_push_subscriptions WHERE ${due} LIMIT 1`, now, now, now)),
    claimPush(now) {
      return all(`UPDATE ticket_push_subscriptions SET sendAt=?,attempts=attempts+1 WHERE ticketId IN (
        SELECT ticketId FROM ticket_push_subscriptions WHERE ${due} ORDER BY sendAt,ticketId LIMIT 4
      ) RETURNING ticketId,endpoint,p256dh,auth,messageId,sendBy,attempts`, now + 15, now, now, now)
    },
    finishPush(job, nextAttempt) {
      run(`UPDATE ticket_push_subscriptions SET sendAt=? WHERE ticketId=? AND messageId=? AND attempts=?`,
        nextAttempt, job.ticketId, job.messageId, job.attempts)
    },
    removeFailedPush(job) {
      run(`DELETE FROM ticket_push_subscriptions WHERE ticketId=? AND messageId=? AND attempts=?`,
        job.ticketId, job.messageId, job.attempts)
    }
  }
}
