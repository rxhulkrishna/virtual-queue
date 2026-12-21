-- Revision changes commit and roll back with the data, including writes from another server.
ALTER TABLE queues ADD COLUMN publicRevision INTEGER NOT NULL DEFAULT 0;
ALTER TABLE queues ADD COLUMN ticketRevision INTEGER NOT NULL DEFAULT 0;
ALTER TABLE queues ADD COLUMN staffRevision INTEGER NOT NULL DEFAULT 0;
ALTER TABLE queues ADD COLUMN waitingRevision INTEGER NOT NULL DEFAULT 0;
ALTER TABLE queues ADD COLUMN metricsRevision INTEGER NOT NULL DEFAULT 0;

CREATE TRIGGER queue_settings_changed AFTER UPDATE OF paused,pauseMessage,intakeRevision,joinCodeHash,joinCodeExpiresAt ON queues
WHEN OLD.paused != NEW.paused OR OLD.pauseMessage != NEW.pauseMessage OR OLD.intakeRevision != NEW.intakeRevision
  OR OLD.joinCodeHash IS NOT NEW.joinCodeHash OR OLD.joinCodeExpiresAt IS NOT NEW.joinCodeExpiresAt
BEGIN
  UPDATE queues SET publicRevision=publicRevision+1 WHERE id=NEW.id;
END;

CREATE TRIGGER ticket_added AFTER INSERT ON tickets
BEGIN
  UPDATE queues SET publicRevision=publicRevision+1, waitingRevision=waitingRevision+1 WHERE id=NEW.queueId;
END;

CREATE TRIGGER ticket_changed AFTER UPDATE ON tickets
BEGIN
  UPDATE queues SET ticketRevision=ticketRevision+1,
    publicRevision=publicRevision+(OLD.counterId IS NOT NEW.counterId OR
      (OLD.status='waiting') != (NEW.status='waiting') OR
      (OLD.status IN ('called','arrived')) != (NEW.status IN ('called','arrived'))),
    waitingRevision=waitingRevision+(OLD.status='waiting' OR NEW.status='waiting')
  WHERE id=NEW.queueId;
END;

-- Only staff watching the other queues sharing this counter need a busy-state update.
CREATE TRIGGER counter_occupancy_changed AFTER UPDATE OF status,counterId ON tickets
WHEN OLD.counterId IS NOT NEW.counterId OR (OLD.status IN ('called','arrived')) != (NEW.status IN ('called','arrived'))
BEGIN
  UPDATE queues SET staffRevision=staffRevision+1 WHERE id != NEW.queueId AND id IN
    (SELECT queueId FROM queue_counters WHERE enabled=1 AND counterId IN (OLD.counterId,NEW.counterId));
END;

CREATE TRIGGER counter_pause_changed AFTER UPDATE OF paused ON counters WHEN OLD.paused != NEW.paused
BEGIN
  UPDATE queues SET staffRevision=staffRevision+1 WHERE id IN
    (SELECT queueId FROM queue_counters WHERE enabled=1 AND counterId=NEW.id);
END;

CREATE TRIGGER shift_changed AFTER INSERT ON queue_events
BEGIN
  UPDATE queues SET metricsRevision=metricsRevision+1 WHERE id=NEW.queueId;
END;
