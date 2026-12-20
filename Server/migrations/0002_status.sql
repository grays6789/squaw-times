-- Exactly one cache row per provider. A failed attempt advances attempted_slot,
-- but never extends the observation time or overwrites a useful result.
CREATE TABLE ski_status_feed (
  provider TEXT PRIMARY KEY NOT NULL CHECK (provider IN ('palisades', 'alpine', 'palisadesReport')),
  attempted_slot INTEGER NOT NULL,
  last_success INTEGER,
  payload TEXT
);
