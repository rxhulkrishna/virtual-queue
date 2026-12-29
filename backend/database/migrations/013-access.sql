ALTER TABLE companies ADD COLUMN suspended INTEGER NOT NULL DEFAULT 0 CHECK(suspended IN (0,1));
ALTER TABLE companies ADD COLUMN staffRevision INTEGER NOT NULL DEFAULT 0;
ALTER TABLE accounts ADD COLUMN fullName TEXT NOT NULL DEFAULT '';
ALTER TABLE accounts ADD COLUMN employeeId TEXT NOT NULL DEFAULT '';
ALTER TABLE accounts ADD COLUMN email TEXT NOT NULL DEFAULT '';
ALTER TABLE accounts ADD COLUMN archived INTEGER NOT NULL DEFAULT 0 CHECK(archived=0 OR (archived=1 AND disabled=1));
CREATE UNIQUE INDEX account_email ON accounts(email COLLATE NOCASE) WHERE email!='';
CREATE INDEX sessions_by_user ON staff_sessions(username,expiresAt);
CREATE TABLE password_resets (
  username TEXT NOT NULL REFERENCES accounts(username),
  channel TEXT NOT NULL CHECK(channel IN ('admin','email')),
  tokenHash TEXT UNIQUE NOT NULL,
  expiresAt INTEGER NOT NULL,
  PRIMARY KEY(username,channel)
);
CREATE TABLE audit_log (
  id INTEGER PRIMARY KEY,
  at INTEGER NOT NULL DEFAULT (unixepoch()),
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  target TEXT NOT NULL,
  companyId TEXT REFERENCES companies(id)
);
CREATE INDEX audit_by_company ON audit_log(companyId,id DESC);
CREATE INDEX audit_by_account ON audit_log(actor,action,id DESC);
CREATE TRIGGER access_changed AFTER UPDATE OF disabled,salt,email ON accounts
WHEN NEW.disabled=1 OR NEW.salt IS NOT OLD.salt OR NEW.email!=OLD.email
BEGIN
  DELETE FROM password_resets WHERE username=NEW.username;
END;
CREATE TRIGGER company_access_changed AFTER UPDATE OF suspended ON companies WHEN NEW.suspended!=OLD.suspended
BEGIN
  UPDATE platform SET revision=revision+1;
  UPDATE queues SET publicRevision=publicRevision+1 WHERE companyId=NEW.id;
END;
CREATE TRIGGER staff_created AFTER INSERT ON accounts WHEN NEW.role='staff'
BEGIN UPDATE companies SET staffRevision=staffRevision+1 WHERE id=NEW.companyId; END;
CREATE TRIGGER staff_updated AFTER UPDATE ON accounts WHEN NEW.role='staff'
BEGIN UPDATE companies SET staffRevision=staffRevision+1 WHERE id=NEW.companyId; END;
CREATE TRIGGER staff_assigned AFTER INSERT ON staff_queues
BEGIN UPDATE companies SET staffRevision=staffRevision+1 WHERE id=(SELECT companyId FROM accounts WHERE username=NEW.username); END;
CREATE TRIGGER staff_unassigned AFTER DELETE ON staff_queues
BEGIN UPDATE companies SET staffRevision=staffRevision+1 WHERE id=(SELECT companyId FROM accounts WHERE username=OLD.username); END;
CREATE TRIGGER staff_queue_created AFTER INSERT ON queues
BEGIN UPDATE companies SET staffRevision=staffRevision+1 WHERE id=NEW.companyId; END;
CREATE TRIGGER staff_queue_changed AFTER UPDATE OF enabled,label ON queues
WHEN OLD.enabled!=NEW.enabled OR OLD.label!=NEW.label
BEGIN UPDATE companies SET staffRevision=staffRevision+1 WHERE id=NEW.companyId; END;
