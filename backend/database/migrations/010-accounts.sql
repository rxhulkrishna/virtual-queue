ALTER TABLE queues ADD COLUMN ticketPrefix TEXT NOT NULL DEFAULT 'A' CHECK(ticketPrefix GLOB '[A-Z]');
ALTER TABLE companies ADD COLUMN label TEXT NOT NULL DEFAULT '';
UPDATE companies SET label=id;
ALTER TABLE companies ADD COLUMN revision INTEGER NOT NULL DEFAULT 0;

CREATE TABLE installation (
  id INTEGER PRIMARY KEY CHECK(id=1),
  source TEXT NOT NULL CHECK(source IN ('pilot','operator'))
);

CREATE TABLE accounts (
  username TEXT PRIMARY KEY,
  role TEXT NOT NULL CHECK(role IN ('admin','staff')),
  companyId TEXT REFERENCES companies(id),
  salt TEXT,
  verifier BLOB,
  disabled INTEGER NOT NULL DEFAULT 0 CHECK(disabled IN (0,1)),
  setupHash TEXT UNIQUE,
  setupExpiresAt INTEGER,
  CHECK(companyId IS NOT NULL OR role='staff'),
  CHECK((setupHash IS NULL) = (setupExpiresAt IS NULL)),
  CHECK((salt IS NULL) = (verifier IS NULL))
);

CREATE TABLE staff_queues (
  username TEXT NOT NULL REFERENCES accounts(username),
  queueId TEXT NOT NULL REFERENCES queues(id),
  PRIMARY KEY(username,queueId)
);
