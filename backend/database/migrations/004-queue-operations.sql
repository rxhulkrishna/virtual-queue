ALTER TABLE queues ADD COLUMN intakeState TEXT NOT NULL DEFAULT 'open'
  CHECK(intakeState IN ('open','draining','ended'));
ALTER TABLE queues ADD COLUMN intakeMessage TEXT NOT NULL DEFAULT '';
ALTER TABLE queues ADD COLUMN intakeRevision INTEGER NOT NULL DEFAULT 0 CHECK(intakeRevision >= 0);
ALTER TABLE queues ADD COLUMN waitingCapacity INTEGER CHECK(waitingCapacity > 0);

ALTER TABLE tickets ADD COLUMN trackingVersion INTEGER NOT NULL DEFAULT 0 CHECK(trackingVersion >= 0);
CREATE INDEX completed_visits_by_queue ON tickets(queueId,resolvedAt DESC) WHERE status='completed';

CREATE TABLE walk_in_tracking_keys (
  keyHash TEXT PRIMARY KEY,
  ticketId INTEGER NOT NULL REFERENCES tickets(id),
  version INTEGER NOT NULL CHECK(version > 0),
  issuedAt INTEGER NOT NULL,
  operator TEXT NOT NULL,
  UNIQUE(ticketId,version)
);

CREATE TABLE visit_transfers (
  requestHash TEXT PRIMARY KEY,
  ticketId INTEGER NOT NULL REFERENCES tickets(id),
  queueId TEXT NOT NULL REFERENCES queues(id),
  fromCounterId INTEGER NOT NULL REFERENCES counters(id),
  toCounterId INTEGER NOT NULL REFERENCES counters(id),
  movedAt INTEGER NOT NULL,
  operator TEXT NOT NULL,
  CHECK(fromCounterId <> toCounterId)
);
