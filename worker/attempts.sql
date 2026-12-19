-- One row per race attempt, from the clock's start to how it ended. Apply to
-- the same database as play.sql. IDs are hashed as play_sessions hashes them,
-- so an attempt joins to its session. No positions are stored: `splits` holds
-- the time, in hundredths of a second from the start, at each checkpoint
-- reached. A later record for the same attempt (one that waited, then went
-- on) replaces the first.
CREATE TABLE IF NOT EXISTS race_attempts (
  attempt_id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  player_id TEXT NOT NULL,
  day TEXT NOT NULL,
  received_at INTEGER NOT NULL,
  course TEXT NOT NULL,
  physics TEXT NOT NULL,
  input_type TEXT NOT NULL,
  assist INTEGER NOT NULL,
  tier TEXT NOT NULL,
  number INTEGER NOT NULL,
  veteran INTEGER NOT NULL,
  end_reason TEXT NOT NULL,
  rings INTEGER NOT NULL,
  splits TEXT NOT NULL,
  time_cs INTEGER,
  elapsed_cs INTEGER NOT NULL,
  since_ring_cs INTEGER NOT NULL,
  breaks INTEGER NOT NULL,
  missed INTEGER NOT NULL,
  revision INTEGER NOT NULL,
  -- The look the attempt was run in, as short ids (src/game/look.js); null
  -- from a page loaded before they were sent. A database made before these
  -- columns gets them from look.sql.
  person TEXT,
  outfit TEXT,
  rope TEXT
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS race_attempt_days ON race_attempts(day);
