-- One person can support only one lift at once. A valid ascent replaces
-- the preceding queue. No coordinates, track or elevation history is stored.
CREATE TABLE ski_activity (
  day TEXT NOT NULL,
  person TEXT NOT NULL,
  lift TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('queued','uphill')),
  observed INTEGER NOT NULL,
  seconds INTEGER NOT NULL,
  PRIMARY KEY (day,person)
);
CREATE INDEX ski_activity_expiry ON ski_activity (kind,observed);
