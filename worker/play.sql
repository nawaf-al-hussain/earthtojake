-- A running total for each play session. Retries update the same row.
CREATE TABLE IF NOT EXISTS play_sessions (
  session_id TEXT PRIMARY KEY,
  player_id TEXT NOT NULL,
  day TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  input_type TEXT NOT NULL,
  revision INTEGER NOT NULL,
  live INTEGER NOT NULL,
  active_ms INTEGER NOT NULL,
  frames INTEGER NOT NULL,
  swings INTEGER NOT NULL,
  dives INTEGER NOT NULL,
  jumps INTEGER NOT NULL,
  climbs INTEGER NOT NULL,
  resets INTEGER NOT NULL,
  challenges INTEGER NOT NULL,
  finishes INTEGER NOT NULL,
  metres INTEGER NOT NULL,
  peak_cms INTEGER NOT NULL,
  swing_ms INTEGER NOT NULL,
  run_ms INTEGER NOT NULL,
  air_ms INTEGER NOT NULL,
  climb_ms INTEGER NOT NULL,
  swim_ms INTEGER NOT NULL,
  shares INTEGER NOT NULL DEFAULT 0,
  -- The look last played in, as short ids (src/game/look.js); null from a
  -- page loaded before they were sent. A database made before these columns
  -- gets them from look.sql.
  person TEXT,
  outfit TEXT,
  rope TEXT
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS play_days ON play_sessions(day);
-- The count of who is playing now reads only the last moments' rows.
CREATE INDEX IF NOT EXISTS play_recent ON play_sessions(updated_at);
