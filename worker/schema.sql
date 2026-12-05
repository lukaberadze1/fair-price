-- Fair Price D1 schema. Apply with: npx wrangler d1 execute fair-price --remote --file=schema.sql
CREATE TABLE IF NOT EXISTS players (
  id         TEXT PRIMARY KEY,      -- random 128-bit id, kept in the player's localStorage
  created_at INTEGER NOT NULL,      -- ms since epoch
  day        INTEGER NOT NULL,      -- game day it was created on
  ip_hash    TEXT NOT NULL          -- sha256(salt | day | ip): only used to cap new ids per network per day
);
CREATE INDEX IF NOT EXISTS players_ip_day ON players (ip_hash, day);

-- One row per player, day and product: the single attempt.
CREATE TABLE IF NOT EXISTS plays (
  player      TEXT NOT NULL,
  day         INTEGER NOT NULL,
  idx         INTEGER NOT NULL,     -- 0..2, the product's place in the day
  call        INTEGER NOT NULL,     -- 1 = said real, 0 = said fake
  started_at  INTEGER NOT NULL,     -- when the call was made; the price timer starts here
  guess       REAL,                 -- NULL = no price (time ran out)
  pts_call    INTEGER,
  pts_price   INTEGER,
  answered_at INTEGER,              -- NULL until the price is in
  PRIMARY KEY (player, day, idx)
);
