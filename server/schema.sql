-- The shared leaderboard's database (Cloudflare D1). Applied by .github/workflows/leaderboard.yml; safe to run again.
-- To hide a cheater or a bad name, run in the D1 console: UPDATE players SET hidden = 1 WHERE name = 'their name';
CREATE TABLE IF NOT EXISTS players (
  id TEXT PRIMARY KEY, -- Discord id
  name TEXT NOT NULL,
  name_key TEXT NOT NULL UNIQUE,
  level INTEGER NOT NULL DEFAULT 1,
  hidden INTEGER NOT NULL DEFAULT 0,
  joined_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  -- Totals, worked out again whenever the player sends something, so the board only reads one row per player.
  minutes INTEGER NOT NULL DEFAULT 0,
  games INTEGER NOT NULL DEFAULT 0,
  wins INTEGER NOT NULL DEFAULT 0,
  losses INTEGER NOT NULL DEFAULT 0,
  season INTEGER NOT NULL DEFAULT 0,
  s_minutes INTEGER NOT NULL DEFAULT 0,
  s_games INTEGER NOT NULL DEFAULT 0,
  s_wins INTEGER NOT NULL DEFAULT 0,
  s_losses INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS days (
  player_id TEXT NOT NULL,
  date TEXT NOT NULL,
  minutes INTEGER NOT NULL,
  games INTEGER NOT NULL,
  wins INTEGER NOT NULL,
  losses INTEGER NOT NULL,
  PRIMARY KEY (player_id, date)
) WITHOUT ROWID;
-- 1.44: what a player shows on their profile. Apart from `players`, so the board never reads the pictures.
CREATE TABLE IF NOT EXISTS profiles (player_id TEXT PRIMARY KEY, picture TEXT, title TEXT, activities TEXT NOT NULL);
-- Only hashes of the sign-in keys are kept.
CREATE TABLE IF NOT EXISTS sessions (key_hash TEXT PRIMARY KEY, discord_id TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS logins (code_hash TEXT PRIMARY KEY, discord_id TEXT NOT NULL, challenge TEXT NOT NULL, expires INTEGER NOT NULL);
