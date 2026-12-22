ALTER TABLE queues ADD COLUMN allowJoinWhilePaused INTEGER NOT NULL DEFAULT 0 CHECK(allowJoinWhilePaused IN (0,1));
ALTER TABLE queues ADD COLUMN returnSeconds INTEGER CHECK(returnSeconds BETWEEN 1 AND 86400);

ALTER TABLE counters ADD COLUMN closed INTEGER NOT NULL DEFAULT 0 CHECK(closed IN (0,1) AND NOT (closed AND paused));
ALTER TABLE counters ADD COLUMN reason TEXT NOT NULL DEFAULT '';
ALTER TABLE counters ADD COLUMN resumeAt INTEGER;
ALTER TABLE counters ADD COLUMN durationMinutes INTEGER;
ALTER TABLE counters ADD COLUMN revision INTEGER NOT NULL DEFAULT 0;

DROP TRIGGER counter_pause_changed;
CREATE TRIGGER counter_availability_changed AFTER UPDATE OF paused,closed,resumeAt,revision ON counters
WHEN OLD.paused != NEW.paused OR OLD.closed != NEW.closed OR OLD.resumeAt IS NOT NEW.resumeAt OR OLD.revision != NEW.revision
BEGIN
  UPDATE queues SET publicRevision=publicRevision+1 WHERE id IN
    (SELECT queueId FROM queue_counters WHERE enabled=1 AND counterId=NEW.id);
END;

CREATE TRIGGER queue_policy_changed AFTER UPDATE OF allowJoinWhilePaused,returnSeconds ON queues
WHEN OLD.allowJoinWhilePaused != NEW.allowJoinWhilePaused OR OLD.returnSeconds IS NOT NEW.returnSeconds
BEGIN
  UPDATE queues SET publicRevision=publicRevision+1 WHERE id=NEW.id;
END;
