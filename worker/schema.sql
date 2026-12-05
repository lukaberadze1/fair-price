-- Fair Price D1 schema. Apply with: npx wrangler d1 execute fair-price --remote --file=schema.sql
-- Every statement is IF NOT EXISTS, so running it again is safe.

CREATE TABLE IF NOT EXISTS players (
  id         TEXT PRIMARY KEY,      -- random 128-bit id, kept in the player's localStorage
  created_at INTEGER NOT NULL,      -- ms since epoch
  day        INTEGER NOT NULL,      -- game day it was created on
  ip_hash    TEXT NOT NULL,         -- sha256(salt | day | ip): only used to cap new ids per network per day
  account    TEXT                   -- set once the player signs in (accounts.id)
);
CREATE INDEX IF NOT EXISTS players_ip_day ON players (ip_hash, day);
CREATE INDEX IF NOT EXISTS players_account ON players (account);

-- One row per player, day and product: the single attempt.
CREATE TABLE IF NOT EXISTS plays (
  player      TEXT NOT NULL,
  day         INTEGER NOT NULL,
  idx         INTEGER NOT NULL,     -- 0..4, the product's place in the day; 4 is the Big Ticket
  call        INTEGER NOT NULL,     -- 1 = said real, 0 = said fake
  sure        INTEGER NOT NULL,     -- 1 = Sure, 0 = Maybe
  started_at  INTEGER NOT NULL,     -- when the call was made; the price timer starts here
  guess       REAL,                 -- NULL = no price (time ran out)
  target      REAL,                 -- the price this answer was scored against
  pts_call    INTEGER,
  pts_price   INTEGER,
  answered_at INTEGER,              -- NULL until the price is in
  valid       INTEGER NOT NULL DEFAULT 0,  -- 1 = counts towards the crowd (not too fast, not absurd)
  PRIMARY KEY (player, day, idx)
);
CREATE INDEX IF NOT EXISTS plays_crowd ON plays (day, idx, valid);

-- A finished day, for "you beat X%", streaks and stats.
CREATE TABLE IF NOT EXISTS results (
  player      TEXT NOT NULL,
  day         INTEGER NOT NULL,
  total       INTEGER NOT NULL,
  finished_at INTEGER NOT NULL,
  PRIMARY KEY (player, day)
);
CREATE INDEX IF NOT EXISTS results_day ON results (day, total);

-- AI tool use per day. who = player id, "ip:<salted hash>" for a network, or "*" for the whole game.
-- kind = text | image | strike (a request the content filter stopped).
CREATE TABLE IF NOT EXISTS ai_usage (
  day     INTEGER NOT NULL,
  who     TEXT NOT NULL,
  kind    TEXT NOT NULL,
  n       INTEGER NOT NULL DEFAULT 0,
  neurons INTEGER NOT NULL DEFAULT 0,   -- estimated Workers AI neurons (0 for Claude/Gemini)
  PRIMARY KEY (day, who, kind)
);
