CREATE TABLE ticket_transfers (
  id INTEGER PRIMARY KEY,
  keyHash TEXT NOT NULL UNIQUE,
  ticketId INTEGER NOT NULL REFERENCES tickets(id),
  queueId TEXT NOT NULL,
  fromCounterId INTEGER NOT NULL,
  toCounterId INTEGER NOT NULL,
  transferredAt INTEGER NOT NULL,
  username TEXT,
  CHECK(fromCounterId <> toCounterId),
  FOREIGN KEY (queueId,fromCounterId) REFERENCES queue_counters(queueId,counterId),
  FOREIGN KEY (queueId,toCounterId) REFERENCES queue_counters(queueId,counterId)
);
CREATE INDEX transfers_by_ticket ON ticket_transfers(ticketId,id);
