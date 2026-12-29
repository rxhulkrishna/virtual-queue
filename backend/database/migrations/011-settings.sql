-- Older tickets take their original prefix from the pilot import until the first prefix edit.
ALTER TABLE tickets ADD COLUMN issuedPrefix TEXT CHECK(issuedPrefix GLOB '[A-Z]');

CREATE TRIGGER settings_capacity_changed AFTER UPDATE OF waitingCapacity ON queues
WHEN OLD.waitingCapacity IS NOT NEW.waitingCapacity
BEGIN
  UPDATE companies SET revision=revision+1 WHERE id=NEW.companyId;
END;
