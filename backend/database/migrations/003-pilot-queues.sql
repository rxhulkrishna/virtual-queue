CREATE TABLE companies (
  id TEXT PRIMARY KEY
);
CREATE TABLE locations (
  companyId TEXT NOT NULL REFERENCES companies(id),
  id TEXT NOT NULL,
  label TEXT NOT NULL,
  PRIMARY KEY (companyId, id)
);
CREATE TABLE queues (
  id TEXT PRIMARY KEY,
  companyId TEXT NOT NULL,
  locationId TEXT NOT NULL,
  label TEXT NOT NULL,
  paused INTEGER NOT NULL DEFAULT 0 CHECK(paused IN (0,1)),
  enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
  pauseMessage TEXT NOT NULL DEFAULT '',
  joinCodeRequired INTEGER NOT NULL DEFAULT 0 CHECK(joinCodeRequired IN (0,1)),
  joinCodeHash TEXT,
  joinCodeExpiresAt INTEGER,
  FOREIGN KEY (companyId, locationId) REFERENCES locations(companyId, id)
);
CREATE TABLE counters (
  id INTEGER PRIMARY KEY,
  companyId TEXT NOT NULL,
  locationId TEXT NOT NULL,
  slug TEXT NOT NULL,
  label TEXT NOT NULL,
  paused INTEGER NOT NULL DEFAULT 0 CHECK(paused IN (0,1)),
  FOREIGN KEY (companyId, locationId) REFERENCES locations(companyId, id),
  UNIQUE(companyId, locationId, slug)
);
CREATE TABLE queue_counters (
  queueId TEXT NOT NULL REFERENCES queues(id),
  counterId INTEGER NOT NULL REFERENCES counters(id),
  enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
  PRIMARY KEY (queueId, counterId)
);
INSERT INTO companies VALUES ('demo-company');
INSERT INTO locations VALUES ('demo-company','demo-location','Demo location');
INSERT INTO queues(id,companyId,locationId,label) VALUES ('main','demo-company','demo-location','Main counter');
INSERT INTO counters(id,companyId,locationId,slug,label)
VALUES (1,'demo-company','demo-location','counter-1','Counter 1'), (2,'demo-company','demo-location','counter-2','Counter 2');
INSERT INTO queue_counters(queueId,counterId) VALUES ('main',1), ('main',2);

ALTER TABLE tickets RENAME TO previous_tickets;
CREATE TABLE tickets (
  id INTEGER PRIMARY KEY,
  request_hash TEXT UNIQUE NOT NULL,
  source TEXT NOT NULL CHECK(source IN ('visitor','walk-in')),
  status TEXT NOT NULL DEFAULT 'waiting'
    CHECK(status IN ('waiting','called','arrived','completed','missed','cancelled','closed','left')),
  calledAt INTEGER,
  returnBy INTEGER,
  recalledAt INTEGER,
  arrivedAt INTEGER,
  resolvedAt INTEGER,
  queueId TEXT NOT NULL REFERENCES queues(id),
  counterId INTEGER,
  position INTEGER NOT NULL,
  number INTEGER NOT NULL,
  deferredAt INTEGER,
  shareable INTEGER NOT NULL DEFAULT 0 CHECK(shareable IN (0,1)),
  FOREIGN KEY (queueId,counterId) REFERENCES queue_counters(queueId,counterId),
  UNIQUE(queueId,number)
);
INSERT INTO tickets
 (id,request_hash,source,status,calledAt,returnBy,recalledAt,arrivedAt,resolvedAt,queueId,counterId,position,number,shareable)
SELECT id,request_hash,source,status,calledAt,returnBy,recalledAt,arrivedAt,resolvedAt,'main',
       CASE WHEN calledAt IS NOT NULL OR status IN ('called','arrived','closed') THEN 1 END,
       id, id, CASE WHEN source='visitor' THEN 1 ELSE 0 END
FROM previous_tickets;
DROP TABLE previous_tickets;
CREATE INDEX line ON tickets(queueId,status,position,id);
CREATE INDEX queue_position ON tickets(queueId,position);
CREATE UNIQUE INDEX one_active_visit_per_counter
ON tickets(counterId) WHERE status IN ('called','arrived');

CREATE TABLE arrival_codes (
  ticketId INTEGER PRIMARY KEY REFERENCES tickets(id),
  counterId INTEGER NOT NULL REFERENCES counters(id),
  code TEXT UNIQUE NOT NULL,
  expiresAt INTEGER NOT NULL,
  usedAt INTEGER
);
CREATE TABLE call_requests (
  keyHash TEXT PRIMARY KEY,
  queueId TEXT NOT NULL,
  counterId INTEGER NOT NULL,
  ticketId INTEGER NOT NULL REFERENCES tickets(id),
  FOREIGN KEY (queueId,counterId) REFERENCES queue_counters(queueId,counterId)
);
CREATE TABLE queue_events (
  id INTEGER PRIMARY KEY,
  queueId TEXT NOT NULL REFERENCES queues(id),
  kind TEXT NOT NULL CHECK(kind IN ('completed','missed','intervention')),
  occurredAt INTEGER NOT NULL
);
CREATE INDEX events_for_shift ON queue_events(queueId,occurredAt,kind);

CREATE TABLE staff_sessions (
  tokenHash TEXT PRIMARY KEY,
  username TEXT NOT NULL,
  credentialStamp TEXT NOT NULL,
  expiresAt INTEGER NOT NULL
);
CREATE INDEX staff_session_expiry ON staff_sessions(expiresAt);

CREATE TABLE rate_windows (
  keyHash TEXT PRIMARY KEY,
  startAt INTEGER NOT NULL,
  hits INTEGER NOT NULL
);
CREATE INDEX rate_window_age ON rate_windows(startAt);
