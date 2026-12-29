ALTER TABLE staff_queues RENAME TO previous_staff_queues;
ALTER TABLE accounts RENAME TO previous_accounts;

CREATE TABLE accounts (
  username TEXT PRIMARY KEY,
  role TEXT NOT NULL CHECK(role IN ('admin','staff','product')),
  companyId TEXT REFERENCES companies(id),
  salt TEXT,
  verifier BLOB,
  disabled INTEGER NOT NULL DEFAULT 0 CHECK(disabled IN (0,1)),
  setupHash TEXT UNIQUE,
  setupExpiresAt INTEGER,
  CHECK(role!='admin' OR companyId IS NOT NULL),
  CHECK(role!='product' OR companyId IS NULL),
  CHECK((setupHash IS NULL) = (setupExpiresAt IS NULL)),
  CHECK((salt IS NULL) = (verifier IS NULL))
);
CREATE UNIQUE INDEX one_product_admin ON accounts(role) WHERE role='product';
CREATE TABLE staff_queues (
  username TEXT NOT NULL REFERENCES accounts(username),
  queueId TEXT NOT NULL REFERENCES queues(id),
  PRIMARY KEY(username,queueId)
);

INSERT INTO accounts SELECT * FROM previous_accounts;
INSERT INTO staff_queues SELECT * FROM previous_staff_queues;
DROP TABLE previous_staff_queues;
DROP TABLE previous_accounts;

CREATE TABLE platform (
  id INTEGER PRIMARY KEY CHECK(id=1),
  revision INTEGER NOT NULL DEFAULT 0,
  bootstrapHash TEXT,
  expiresAt INTEGER
);
INSERT INTO platform(id) VALUES(1);

CREATE TRIGGER account_created AFTER INSERT ON accounts
BEGIN UPDATE platform SET revision=revision+1; END;
CREATE TRIGGER account_changed AFTER UPDATE ON accounts
BEGIN UPDATE platform SET revision=revision+1; END;
CREATE TRIGGER membership_added AFTER INSERT ON staff_queues
BEGIN UPDATE platform SET revision=revision+1; END;
CREATE TRIGGER membership_removed AFTER DELETE ON staff_queues
BEGIN UPDATE platform SET revision=revision+1; END;
CREATE TRIGGER company_created AFTER INSERT ON companies
BEGIN UPDATE platform SET revision=revision+1; END;
CREATE TRIGGER company_renamed AFTER UPDATE OF label ON companies
BEGIN UPDATE platform SET revision=revision+1; END;
CREATE TRIGGER location_renamed AFTER UPDATE OF label ON locations
BEGIN UPDATE platform SET revision=revision+1; END;
CREATE TRIGGER queue_created AFTER INSERT ON queues
BEGIN UPDATE platform SET revision=revision+1; END;
CREATE TRIGGER queue_availability_changed AFTER UPDATE OF enabled,label ON queues
WHEN OLD.enabled!=NEW.enabled OR OLD.label!=NEW.label
BEGIN UPDATE platform SET revision=revision+1; END;
