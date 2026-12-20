-- Extend the provider constraint while preserving prior slot and payload data.
CREATE TABLE ski_status_with_snowy (
  provider TEXT PRIMARY KEY NOT NULL CHECK (provider IN (
    'palisades', 'alpine', 'palisadesReport', 'icecoastOlympic', 'icecoastAlpine', 'snowy'
  )),
  attempted_slot INTEGER NOT NULL,
  last_success INTEGER,
  payload TEXT
);
INSERT INTO ski_status_with_snowy (provider, attempted_slot, last_success, payload)
  SELECT provider, attempted_slot, last_success, payload FROM ski_status_feed;
DROP TABLE ski_status_feed;
ALTER TABLE ski_status_with_snowy RENAME TO ski_status_feed;
