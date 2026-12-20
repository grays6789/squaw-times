-- SQLite cannot extend the original provider CHECK in place. Preserve all
-- cached reports and slot claims while adding two optional provider rows.
CREATE TABLE ski_status_with_icecoast (
  provider TEXT PRIMARY KEY NOT NULL CHECK (provider IN (
    'palisades', 'alpine', 'palisadesReport', 'icecoastOlympic', 'icecoastAlpine'
  )),
  attempted_slot INTEGER NOT NULL,
  last_success INTEGER,
  payload TEXT
);
INSERT INTO ski_status_with_icecoast (provider, attempted_slot, last_success, payload)
  SELECT provider, attempted_slot, last_success, payload FROM ski_status_feed;
DROP TABLE ski_status_feed;
ALTER TABLE ski_status_with_icecoast RENAME TO ski_status_feed;
