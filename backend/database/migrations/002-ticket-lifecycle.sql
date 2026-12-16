ALTER TABLE tickets RENAME TO legacy_tickets;
CREATE TABLE tickets (
  id INTEGER PRIMARY KEY,
  request_hash TEXT UNIQUE NOT NULL,
  source TEXT NOT NULL CHECK(source IN ('visitor','walk-in')),
  status TEXT NOT NULL DEFAULT 'waiting'
    CHECK(status IN ('waiting','called','arrived','completed','missed','cancelled','closed')),
  calledAt INTEGER,
  returnBy INTEGER,
  recalledAt INTEGER,
  arrivedAt INTEGER,
  resolvedAt INTEGER
);
INSERT INTO tickets (id, request_hash, source, status, resolvedAt)
SELECT id, request_hash, source,
       CASE status WHEN 'called' THEN 'closed' ELSE status END,
       CASE status WHEN 'called' THEN unixepoch() END
FROM legacy_tickets;
DROP TABLE legacy_tickets;
CREATE INDEX line ON tickets(status, id);
CREATE UNIQUE INDEX one_active_visit ON tickets ((1)) WHERE status IN ('called','arrived');
