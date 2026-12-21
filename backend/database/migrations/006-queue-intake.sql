ALTER TABLE queues ADD COLUMN intakeState TEXT NOT NULL DEFAULT 'open'
  CHECK(intakeState IN ('open','draining','ended'));
ALTER TABLE queues ADD COLUMN intakeMessage TEXT NOT NULL DEFAULT '';
ALTER TABLE queues ADD COLUMN intakeRevision INTEGER NOT NULL DEFAULT 0 CHECK(intakeRevision >= 0);
ALTER TABLE queues ADD COLUMN waitingCapacity INTEGER CHECK(waitingCapacity > 0);
