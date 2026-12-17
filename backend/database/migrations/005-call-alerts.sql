CREATE TABLE ticket_push_subscriptions (
  ticketId INTEGER PRIMARY KEY REFERENCES tickets(id),
  endpoint TEXT NOT NULL,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  expiresAt INTEGER NOT NULL,
  messageId TEXT,
  sendAt INTEGER,
  sendBy INTEGER,
  attempts INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX pending_call_alerts ON ticket_push_subscriptions(sendAt) WHERE sendAt IS NOT NULL;
CREATE INDEX push_subscription_expiry ON ticket_push_subscriptions(expiresAt);

CREATE TRIGGER drop_inactive_ticket_push_subscription AFTER UPDATE OF status, trackingVersion ON tickets
WHEN NEW.status NOT IN ('waiting', 'called') OR NEW.trackingVersion <> OLD.trackingVersion
BEGIN
  DELETE FROM ticket_push_subscriptions WHERE ticketId=NEW.id;
END;
