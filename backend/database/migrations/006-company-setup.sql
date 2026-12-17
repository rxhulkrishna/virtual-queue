ALTER TABLE locations ADD COLUMN managed INTEGER NOT NULL DEFAULT 0 CHECK(managed IN (0,1));
ALTER TABLE queues ADD COLUMN managed INTEGER NOT NULL DEFAULT 0 CHECK(managed IN (0,1));
ALTER TABLE counters ADD COLUMN managed INTEGER NOT NULL DEFAULT 0 CHECK(managed IN (0,1));

CREATE TABLE managed_staff (
  username TEXT PRIMARY KEY,
  companyId TEXT NOT NULL REFERENCES companies(id),
  queueIds TEXT NOT NULL CHECK(json_valid(queueIds)),
  salt TEXT NOT NULL,
  verifier TEXT NOT NULL,
  createdAt INTEGER NOT NULL
);

CREATE TABLE staff_invitations (
  keyHash TEXT PRIMARY KEY,
  companyId TEXT NOT NULL REFERENCES companies(id),
  username TEXT NOT NULL,
  queueIds TEXT NOT NULL CHECK(json_valid(queueIds)),
  issuedBy TEXT NOT NULL,
  expiresAt INTEGER NOT NULL,
  activatedAt INTEGER
);
CREATE INDEX active_staff_invitations ON staff_invitations(username,expiresAt) WHERE activatedAt IS NULL;
