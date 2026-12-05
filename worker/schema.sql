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
  started_at  INTEGER NOT NULL,     -- when the product was shown; the price timer starts here
  guess       REAL,                 -- NULL = no price (time ran out)
  target      REAL,                 -- the price this answer was scored against
  pts_call    INTEGER,
  pts_price   INTEGER,
  answered_at INTEGER,              -- NULL until the real/fake call is in (the price comes first; pts_price set = priced)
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

-- ---------------- accounts (optional; the daily game needs none) ----------------
CREATE TABLE IF NOT EXISTS accounts (
  id          TEXT PRIMARY KEY,
  username    TEXT NOT NULL UNIQUE,  -- lower case, 3-20 of a-z 0-9 _
  display     TEXT NOT NULL,
  pass        TEXT,                  -- "pbkdf2$<iterations>$<salt hex>$<hash hex>", NULL for Google-only accounts
  email       TEXT,                  -- optional
  google      TEXT UNIQUE,           -- Google account id (sub)
  player      TEXT,                  -- the account's main daily-game player id
  avatar      TEXT NOT NULL DEFAULT '1f9d1',
  bio         TEXT NOT NULL DEFAULT '',
  dob         TEXT,                  -- YYYY-MM-DD, only if the user entered it for 18+
  adult       INTEGER NOT NULL DEFAULT 0,
  role        TEXT NOT NULL DEFAULT 'user',  -- user | admin | banned
  created_at  INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash  TEXT PRIMARY KEY,      -- sha256 of the bearer token; the token itself is never stored
  account     TEXT NOT NULL,
  created_at  INTEGER NOT NULL,
  expires_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_account ON sessions (account);

-- ---------------- Nonsense Tank boards ----------------
CREATE TABLE IF NOT EXISTS posts (
  id          TEXT PRIMARY KEY,
  account     TEXT NOT NULL,
  created_at  INTEGER NOT NULL,
  week        INTEGER NOT NULL,      -- weeks since 30 Nov 2026 (Mondays, UTC)
  title       TEXT NOT NULL,
  pitch       TEXT NOT NULL,
  kind        TEXT NOT NULL,         -- real | concept | joke
  link        TEXT,
  price       REAL,
  adult       INTEGER NOT NULL DEFAULT 0,
  slides      TEXT NOT NULL,         -- JSON: [{t: template, h: heading, x: text, m: [{k: media key, v: 1 if video}]}]
  ticker      TEXT NOT NULL UNIQUE,
  status      TEXT NOT NULL DEFAULT 'live',  -- live | hidden (reported, waiting for review) | removed
  upvotes     INTEGER NOT NULL DEFAULT 0,
  comments    INTEGER NOT NULL DEFAULT 0,
  reactions   TEXT NOT NULL DEFAULT '{}',
  coins_in    INTEGER NOT NULL DEFAULT 0,    -- coins invested, ever
  reports     INTEGER NOT NULL DEFAULT 0,
  price_now   REAL NOT NULL DEFAULT 10,      -- the stock price at the last market tick
  price_prev  REAL NOT NULL DEFAULT 10,      -- 24 hours ago
  hype        REAL NOT NULL DEFAULT 0,
  last_active INTEGER NOT NULL,              -- last engagement, for delisting
  listed      INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS posts_feed ON posts (adult, status, created_at);
CREATE INDEX IF NOT EXISTS posts_week ON posts (adult, status, week);
CREATE INDEX IF NOT EXISTS posts_account ON posts (account, created_at);

CREATE TABLE IF NOT EXISTS events (  -- engagement, for hype and the hot sort
  post TEXT NOT NULL, at INTEGER NOT NULL, kind TEXT NOT NULL, weight REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS events_post ON events (post, at);

CREATE TABLE IF NOT EXISTS votes (post TEXT NOT NULL, account TEXT NOT NULL, PRIMARY KEY (post, account));
CREATE TABLE IF NOT EXISTS reacts (post TEXT NOT NULL, account TEXT NOT NULL, emoji TEXT NOT NULL, PRIMARY KEY (post, account));
CREATE TABLE IF NOT EXISTS comments (
  id TEXT PRIMARY KEY, post TEXT NOT NULL, account TEXT NOT NULL, parent TEXT, text TEXT NOT NULL,
  created_at INTEGER NOT NULL, upvotes INTEGER NOT NULL DEFAULT 0, pinned INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'live'
);
CREATE INDEX IF NOT EXISTS comments_post ON comments (post, created_at);
CREATE TABLE IF NOT EXISTS comment_votes (comment TEXT NOT NULL, account TEXT NOT NULL, PRIMARY KEY (comment, account));
CREATE TABLE IF NOT EXISTS reports (
  kind TEXT NOT NULL, target TEXT NOT NULL, account TEXT NOT NULL, reason TEXT, at INTEGER NOT NULL, PRIMARY KEY (kind, target, account)
);
CREATE TABLE IF NOT EXISTS media (
  key TEXT PRIMARY KEY, account TEXT NOT NULL, type TEXT NOT NULL, size INTEGER NOT NULL, created_at INTEGER NOT NULL
);

-- ---------------- the coin market ----------------
CREATE TABLE IF NOT EXISTS wallets (
  account     TEXT PRIMARY KEY,
  allowance   INTEGER NOT NULL,      -- today's 1,000 coins; reset at midnight UTC
  allow_day   INTEGER NOT NULL,      -- the game day the allowance belongs to
  bank        REAL NOT NULL DEFAULT 0,  -- winnings, kept forever
  week_start  REAL NOT NULL DEFAULT 0,  -- net worth at the start of this week
  week        INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS holdings (
  id          TEXT PRIMARY KEY,
  account     TEXT NOT NULL,
  post        TEXT NOT NULL,
  kind        TEXT NOT NULL,         -- long | fade | founder
  shares      REAL NOT NULL,         -- long and founder: shares; fade: coins put in
  price_in    REAL NOT NULL,         -- price when opened
  cost        REAL NOT NULL,         -- coins paid
  opened_at   INTEGER NOT NULL,
  locked_until INTEGER NOT NULL DEFAULT 0,
  closed_at   INTEGER,
  paid        REAL                   -- coins paid out on close
);
CREATE INDEX IF NOT EXISTS holdings_account ON holdings (account, closed_at);
CREATE INDEX IF NOT EXISTS holdings_post ON holdings (post, closed_at);
CREATE TABLE IF NOT EXISTS bonds (
  id TEXT PRIMARY KEY, account TEXT NOT NULL, coins REAL NOT NULL, opened_at INTEGER NOT NULL, matures_at INTEGER NOT NULL, paid INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS prices (post TEXT NOT NULL, at INTEGER NOT NULL, price REAL NOT NULL, PRIMARY KEY (post, at));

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
