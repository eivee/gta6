-- Everything the site keeps in localStorage, one row per key, stored as the exact string the browser
-- holds. A NULL value is a deletion that still has to reach other devices. updated_at is the
-- browser's clock in milliseconds; the newest write wins.
CREATE TABLE kv (
  key        TEXT    PRIMARY KEY,
  value      TEXT,
  updated_at INTEGER NOT NULL
) STRICT;
