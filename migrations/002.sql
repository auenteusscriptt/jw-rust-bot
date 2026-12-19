CREATE TABLE artwork (
  event INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  slot TEXT NOT NULL CHECK(slot IN ('banner','logo')),
  name TEXT NOT NULL,
  bytes BLOB NOT NULL,
  PRIMARY KEY(event,slot)
);
