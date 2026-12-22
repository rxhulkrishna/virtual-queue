ALTER TABLE queues ADD COLUMN announcementRevision INTEGER NOT NULL DEFAULT 0;

CREATE TABLE display_announcements (
  queueId TEXT NOT NULL,
  eventId INTEGER NOT NULL,
  ticketId INTEGER NOT NULL REFERENCES tickets(id),
  counterId INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('call','recall','manual')),
  occurredAt INTEGER NOT NULL,
  keyHash TEXT UNIQUE,
  superseded INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(queueId,eventId),
  FOREIGN KEY(queueId,counterId) REFERENCES queue_counters(queueId,counterId)
);
CREATE INDEX current_announcements ON display_announcements(ticketId) WHERE superseded=0;
CREATE INDEX recent_announcements ON display_announcements(queueId,occurredAt) WHERE superseded=0;

CREATE TRIGGER retire_announcements AFTER UPDATE OF status,counterId,recalledAt ON tickets
WHEN OLD.status='called' AND (NEW.status!='called' OR NEW.counterId IS NOT OLD.counterId
  OR NEW.recalledAt IS NOT OLD.recalledAt)
BEGIN
  UPDATE display_announcements SET superseded=1 WHERE ticketId=NEW.id AND superseded=0;
  UPDATE queues SET announcementRevision=announcementRevision+1 WHERE id=NEW.queueId AND changes()>0;
END;
