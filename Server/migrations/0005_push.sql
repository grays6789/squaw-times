-- One recipient per opt-in invitation. No day key or GPS record in this table.
CREATE TABLE ski_push_members (
  member TEXT PRIMARY KEY NOT NULL,
  device TEXT UNIQUE NOT NULL,
  scope TEXT NOT NULL,
  renewed INTEGER NOT NULL
);

-- One row per lift. A single SQL statement elects the worker that can send.
CREATE TABLE ski_push_events (
  lift TEXT PRIMARY KEY NOT NULL,
  seen INTEGER NOT NULL,
  claim TEXT NOT NULL
);
