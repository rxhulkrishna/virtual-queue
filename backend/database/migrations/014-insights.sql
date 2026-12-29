ALTER TABLE companies ADD COLUMN brandColor TEXT NOT NULL DEFAULT '#2554dc';
ALTER TABLE companies ADD COLUMN welcome TEXT NOT NULL DEFAULT '';
ALTER TABLE companies ADD COLUMN logo TEXT NOT NULL DEFAULT '';

CREATE TRIGGER public_brand_changed AFTER UPDATE OF label,brandColor,welcome,logo ON companies
WHEN OLD.label!=NEW.label OR OLD.brandColor!=NEW.brandColor OR OLD.welcome!=NEW.welcome OR OLD.logo!=NEW.logo
BEGIN
  UPDATE queues SET publicRevision=publicRevision+1 WHERE companyId=NEW.id;
END;

CREATE INDEX ticket_report_join ON tickets(queueId,joinedAt);
CREATE INDEX ticket_report_outcome ON tickets(queueId,resolvedAt);
CREATE INDEX ticket_report_call ON tickets(queueId,calledAt);
CREATE INDEX ticket_report_defer ON tickets(queueId,deferredAt);

CREATE TRIGGER shared_wait_changed AFTER UPDATE OF status,counterId ON tickets
WHEN OLD.counterId IS NOT NEW.counterId OR (OLD.status IN ('called','arrived')) != (NEW.status IN ('called','arrived'))
BEGIN
  UPDATE queues SET publicRevision=publicRevision+1 WHERE id != NEW.queueId AND id IN
    (SELECT queueId FROM queue_counters WHERE enabled=1 AND counterId IN (OLD.counterId,NEW.counterId))
    AND EXISTS (SELECT 1 FROM tickets WHERE queueId=queues.id AND status='completed'
      AND resolvedAt>=unixepoch()-604800 AND resolvedAt>arrivedAt LIMIT 1 OFFSET 4);
END;
