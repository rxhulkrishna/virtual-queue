ALTER TABLE tickets ADD COLUMN joinedAt INTEGER;
CREATE INDEX walk_ins_for_shift ON tickets(queueId,joinedAt) WHERE source='walk-in';
