-- App installs that joined by proving they are the genuine app (Apple App Attest).
-- Only a hash of each install's token is stored.
CREATE TABLE `ski_installs` (
  `digest` text PRIMARY KEY NOT NULL,
  `key_id` text NOT NULL UNIQUE,
  `created` integer NOT NULL,
  `production` integer NOT NULL
);
CREATE TABLE `ski_join_challenges` (
  `challenge` text PRIMARY KEY NOT NULL,
  `expires` integer NOT NULL
);
CREATE TABLE `ski_join_limits` (
  `day` text NOT NULL,
  `source` text NOT NULL,
  `attempts` integer NOT NULL,
  PRIMARY KEY (`day`, `source`)
);
