CREATE TABLE IF NOT EXISTS tickets (
  id INTEGER PRIMARY KEY,
  request_hash TEXT UNIQUE NOT NULL,
  source TEXT NOT NULL CHECK(source IN ('visitor','walk-in')),
  status TEXT NOT NULL DEFAULT 'waiting' CHECK(status IN ('waiting','called'))
);
CREATE INDEX IF NOT EXISTS line ON tickets(status, id);
