-- Totals kept up from the play counts and race attempts, so that nothing on
-- a schedule or a request reads every session (history.js). Apply to the
-- same database as play.sql and attempts.sql. No row here says more than
-- the rows it is made from: hashed browser IDs, days and sums.
--
--   play_players     every browser that has played, once, kept for good:
--                    first and last day seen, and its lifetime sums
--                    (sessions, active time, race starts, finishes), in all
--                    and per input type. challenges > 0: it has raced.
--   player_days        each browser's sums per day and input type, for the
--                    last 90 days (the older ones can be made again from
--                    the sessions, or their archive).
--   play_day_totals  per day and input type ('all' for every input):
--                    browsers, new browsers, sessions, browsers with two or
--                    more sessions, with a minute or more of play, that
--                    swung, that started a race, that finished one; the
--                    top speed and the sums of the counters. Kept for good.
--   attempt_days     race attempts and finishes per day, course, input type
--                    and person ('' for none), and the best finished time.
--                    Kept for good.
--   play_totals      'players' and 'racers', the counts the leaderboard
--                    shows; 'through' and 'attempts_through', how far the
--                    sessions and attempts have been read.
--   history_archive  each day of raw records moved to the archive: where,
--                    how many rows and their checksum (history.js).
--
-- For a database made before these tables, apply this BEFORE deploying the
-- Worker that keeps them up. It fills them from every session and attempt
-- stored, in one run. Records that arrive while it runs, or before the
-- Worker is deployed, are read by the Worker's first pass. Running it again
-- changes nothing; a run that stopped partway is finished by running it
-- again. On an empty database it only makes the tables.

-- Changed rows are found through these. (Not one that starts with
-- player_id: the count of who is playing now would scan it.)
CREATE INDEX IF NOT EXISTS play_browser_days ON play_sessions(day, player_id, input_type);
CREATE INDEX IF NOT EXISTS race_attempt_recent ON race_attempts(received_at);

CREATE TABLE IF NOT EXISTS play_players (
  player_id TEXT PRIMARY KEY,
  first_day TEXT NOT NULL,
  last_day TEXT NOT NULL,
  sessions INTEGER NOT NULL DEFAULT 0,
  active_ms INTEGER NOT NULL DEFAULT 0,
  challenges INTEGER NOT NULL DEFAULT 0,
  finishes INTEGER NOT NULL DEFAULT 0,
  keyboard_sessions INTEGER NOT NULL DEFAULT 0,
  keyboard_challenges INTEGER NOT NULL DEFAULT 0,
  keyboard_finishes INTEGER NOT NULL DEFAULT 0,
  touch_sessions INTEGER NOT NULL DEFAULT 0,
  touch_challenges INTEGER NOT NULL DEFAULT 0,
  touch_finishes INTEGER NOT NULL DEFAULT 0,
  gamepad_sessions INTEGER NOT NULL DEFAULT 0,
  gamepad_challenges INTEGER NOT NULL DEFAULT 0,
  gamepad_finishes INTEGER NOT NULL DEFAULT 0
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS player_days (
  day TEXT NOT NULL,
  player_id TEXT NOT NULL,
  input_type TEXT NOT NULL,
  sessions INTEGER NOT NULL,
  peak_cms INTEGER NOT NULL,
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
  swing_ms INTEGER NOT NULL,
  run_ms INTEGER NOT NULL,
  air_ms INTEGER NOT NULL,
  climb_ms INTEGER NOT NULL,
  swim_ms INTEGER NOT NULL,
  PRIMARY KEY (day, player_id, input_type)
) WITHOUT ROWID;
-- The same columns: what one pass has read. Passes now read it as part of
-- each statement (history.js) and leave this table empty; it stays so that
-- databases made before and after match.
CREATE TABLE IF NOT EXISTS player_stage (
  day TEXT NOT NULL,
  player_id TEXT NOT NULL,
  input_type TEXT NOT NULL,
  sessions INTEGER NOT NULL,
  peak_cms INTEGER NOT NULL,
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
  swing_ms INTEGER NOT NULL,
  run_ms INTEGER NOT NULL,
  air_ms INTEGER NOT NULL,
  climb_ms INTEGER NOT NULL,
  swim_ms INTEGER NOT NULL,
  PRIMARY KEY (day, player_id, input_type)
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS play_day_totals (
  day TEXT NOT NULL,
  input_type TEXT NOT NULL,
  players INTEGER NOT NULL DEFAULT 0,
  new_players INTEGER NOT NULL DEFAULT 0,
  sessions INTEGER NOT NULL DEFAULT 0,
  repeaters INTEGER NOT NULL DEFAULT 0,
  engaged INTEGER NOT NULL DEFAULT 0,
  swingers INTEGER NOT NULL DEFAULT 0,
  racers INTEGER NOT NULL DEFAULT 0,
  finishers INTEGER NOT NULL DEFAULT 0,
  peak_cms INTEGER NOT NULL DEFAULT 0,
  active_ms INTEGER NOT NULL DEFAULT 0,
  frames INTEGER NOT NULL DEFAULT 0,
  swings INTEGER NOT NULL DEFAULT 0,
  dives INTEGER NOT NULL DEFAULT 0,
  jumps INTEGER NOT NULL DEFAULT 0,
  climbs INTEGER NOT NULL DEFAULT 0,
  resets INTEGER NOT NULL DEFAULT 0,
  challenges INTEGER NOT NULL DEFAULT 0,
  finishes INTEGER NOT NULL DEFAULT 0,
  metres INTEGER NOT NULL DEFAULT 0,
  swing_ms INTEGER NOT NULL DEFAULT 0,
  run_ms INTEGER NOT NULL DEFAULT 0,
  air_ms INTEGER NOT NULL DEFAULT 0,
  climb_ms INTEGER NOT NULL DEFAULT 0,
  swim_ms INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, input_type)
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS attempt_days (
  day TEXT NOT NULL,
  course TEXT NOT NULL,
  input_type TEXT NOT NULL,
  person TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  finishes INTEGER NOT NULL DEFAULT 0,
  best_cs INTEGER,
  PRIMARY KEY (day, course, input_type, person)
) WITHOUT ROWID;
-- How each attempt that may still change, or was read in the last pass, was
-- counted: an attempt that waited ('idle' or 'hidden') can be taken up
-- again and end another way.
CREATE TABLE IF NOT EXISTS attempt_folds (
  attempt_id TEXT PRIMARY KEY,
  day TEXT NOT NULL,
  course TEXT NOT NULL,
  input_type TEXT NOT NULL,
  person TEXT NOT NULL,
  finished INTEGER NOT NULL,
  time_cs INTEGER,
  open INTEGER NOT NULL,
  received_at INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS attempt_fold_ages ON attempt_folds(open, received_at);
-- The attempts one pass has read: left empty now, as player_stage is.
CREATE TABLE IF NOT EXISTS attempt_stage (
  attempt_id TEXT PRIMARY KEY,
  day TEXT NOT NULL,
  course TEXT NOT NULL,
  input_type TEXT NOT NULL,
  person TEXT NOT NULL,
  finished INTEGER NOT NULL,
  time_cs INTEGER,
  open INTEGER NOT NULL,
  received_at INTEGER NOT NULL
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS play_totals (key TEXT PRIMARY KEY, value INTEGER NOT NULL) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS history_archive (
  tbl TEXT NOT NULL,
  day TEXT NOT NULL,
  part INTEGER NOT NULL,
  key TEXT NOT NULL,
  rows INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (tbl, day, part)
) WITHOUT ROWID;

-- The fill, only until it has finished once (play_totals 'through'). Each
-- table is made again from scratch, so a run that stopped partway leaves
-- nothing counted twice. Each statement reads its table from the lower
-- bound (SELECT '' WHERE NOT EXISTS (SELECT 1 FROM play_totals WHERE key = 'through')): '' before the fill has finished,
-- and nothing after, so running the file again reads next to nothing.
--
-- First, where the records stand now: the Worker's first pass reads all
-- that changes from here on, however long the rest takes. (An aggregate
-- gives a row even from no rows, so the condition goes outside it.)
INSERT INTO play_totals (key, value)
  SELECT * FROM (SELECT 'start', COALESCE(MAX(updated_at), 0) FROM play_sessions)
  WHERE NOT EXISTS (SELECT 1 FROM play_totals WHERE key = 'through')
  ON CONFLICT(key) DO UPDATE SET value = excluded.value;
INSERT INTO play_totals (key, value)
  SELECT * FROM (SELECT 'attempts_start', COALESCE(MAX(received_at), 0) FROM race_attempts)
  WHERE NOT EXISTS (SELECT 1 FROM play_totals WHERE key = 'through')
  ON CONFLICT(key) DO UPDATE SET value = excluded.value;

DELETE FROM player_days WHERE day >= (SELECT '' WHERE NOT EXISTS (SELECT 1 FROM play_totals WHERE key = 'through'));
INSERT INTO player_days
  SELECT day, player_id, input_type, COUNT(*), MAX(peak_cms), SUM(active_ms), SUM(frames), SUM(swings), SUM(dives),
    SUM(jumps), SUM(climbs), SUM(resets), SUM(challenges), SUM(finishes), SUM(metres), SUM(swing_ms), SUM(run_ms),
    SUM(air_ms), SUM(climb_ms), SUM(swim_ms)
  FROM play_sessions
  WHERE day >= (SELECT '' WHERE NOT EXISTS (SELECT 1 FROM play_totals WHERE key = 'through'))
  GROUP BY day, player_id, input_type;

DELETE FROM play_players WHERE player_id >= (SELECT '' WHERE NOT EXISTS (SELECT 1 FROM play_totals WHERE key = 'through'));
INSERT INTO play_players
  SELECT player_id, MIN(day), MAX(day), SUM(sessions), SUM(active_ms), SUM(challenges), SUM(finishes),
    SUM(CASE WHEN input_type = 'keyboard' THEN sessions ELSE 0 END),
    SUM(CASE WHEN input_type = 'keyboard' THEN challenges ELSE 0 END),
    SUM(CASE WHEN input_type = 'keyboard' THEN finishes ELSE 0 END),
    SUM(CASE WHEN input_type = 'touch' THEN sessions ELSE 0 END),
    SUM(CASE WHEN input_type = 'touch' THEN challenges ELSE 0 END),
    SUM(CASE WHEN input_type = 'touch' THEN finishes ELSE 0 END),
    SUM(CASE WHEN input_type = 'gamepad' THEN sessions ELSE 0 END),
    SUM(CASE WHEN input_type = 'gamepad' THEN challenges ELSE 0 END),
    SUM(CASE WHEN input_type = 'gamepad' THEN finishes ELSE 0 END)
  FROM player_days
  WHERE day >= (SELECT '' WHERE NOT EXISTS (SELECT 1 FROM play_totals WHERE key = 'through'))
  GROUP BY player_id;

DELETE FROM play_day_totals WHERE day >= (SELECT '' WHERE NOT EXISTS (SELECT 1 FROM play_totals WHERE key = 'through'));
-- Each input type: one player_days row is one browser on that day.
INSERT INTO play_day_totals (day, input_type, players, sessions, repeaters, engaged, swingers, racers, finishers,
    peak_cms, active_ms, frames, swings, dives, jumps, climbs, resets, challenges, finishes, metres, swing_ms, run_ms,
    air_ms, climb_ms, swim_ms)
  SELECT day, input_type, COUNT(*), SUM(sessions), SUM(sessions >= 2), SUM(active_ms >= 60000), SUM(swings > 0),
    SUM(challenges > 0), SUM(finishes > 0), MAX(peak_cms), SUM(active_ms), SUM(frames), SUM(swings), SUM(dives),
    SUM(jumps), SUM(climbs), SUM(resets), SUM(challenges), SUM(finishes), SUM(metres), SUM(swing_ms), SUM(run_ms),
    SUM(air_ms), SUM(climb_ms), SUM(swim_ms)
  FROM player_days
  WHERE day >= (SELECT '' WHERE NOT EXISTS (SELECT 1 FROM play_totals WHERE key = 'through'))
  GROUP BY day, input_type;
-- All input types: each browser's day first, then the day.
INSERT INTO play_day_totals (day, input_type, players, sessions, repeaters, engaged, swingers, racers, finishers,
    peak_cms, active_ms, frames, swings, dives, jumps, climbs, resets, challenges, finishes, metres, swing_ms, run_ms,
    air_ms, climb_ms, swim_ms)
  SELECT day, 'all', COUNT(*), SUM(sessions), SUM(sessions >= 2), SUM(active_ms >= 60000), SUM(swings > 0),
    SUM(challenges > 0), SUM(finishes > 0), MAX(peak_cms), SUM(active_ms), SUM(frames), SUM(swings), SUM(dives),
    SUM(jumps), SUM(climbs), SUM(resets), SUM(challenges), SUM(finishes), SUM(metres), SUM(swing_ms), SUM(run_ms),
    SUM(air_ms), SUM(climb_ms), SUM(swim_ms)
  FROM (SELECT day, player_id, SUM(sessions) AS sessions, MAX(peak_cms) AS peak_cms, SUM(active_ms) AS active_ms,
      SUM(frames) AS frames, SUM(swings) AS swings, SUM(dives) AS dives, SUM(jumps) AS jumps, SUM(climbs) AS climbs,
      SUM(resets) AS resets, SUM(challenges) AS challenges, SUM(finishes) AS finishes, SUM(metres) AS metres,
      SUM(swing_ms) AS swing_ms, SUM(run_ms) AS run_ms, SUM(air_ms) AS air_ms, SUM(climb_ms) AS climb_ms,
      SUM(swim_ms) AS swim_ms
    FROM player_days WHERE day >= (SELECT '' WHERE NOT EXISTS (SELECT 1 FROM play_totals WHERE key = 'through')) GROUP BY day, player_id)
  WHERE true
  GROUP BY day;
INSERT INTO play_day_totals (day, input_type, new_players)
  SELECT first_day, 'all', COUNT(*) FROM play_players
  WHERE player_id >= (SELECT '' WHERE NOT EXISTS (SELECT 1 FROM play_totals WHERE key = 'through'))
  GROUP BY first_day
  ON CONFLICT(day, input_type) DO UPDATE SET new_players = excluded.new_players;

DELETE FROM attempt_days WHERE day >= (SELECT '' WHERE NOT EXISTS (SELECT 1 FROM play_totals WHERE key = 'through'));
INSERT INTO attempt_days
  SELECT day, course, input_type, COALESCE(person, ''), COUNT(*), SUM(end_reason = 'finish'),
    MIN(CASE WHEN end_reason = 'finish' THEN time_cs END)
  FROM race_attempts
  WHERE day >= (SELECT '' WHERE NOT EXISTS (SELECT 1 FROM play_totals WHERE key = 'through'))
  GROUP BY day, course, input_type, COALESCE(person, '');
-- The attempts the Worker may read again: those from the last five minutes
-- before the start, and those that waited, from the last week (history.js:
-- overlap, horizon).
DELETE FROM attempt_folds WHERE attempt_id >= (SELECT '' WHERE NOT EXISTS (SELECT 1 FROM play_totals WHERE key = 'through'));
INSERT INTO attempt_folds
  SELECT attempt_id, day, course, input_type, COALESCE(person, ''), end_reason = 'finish',
    CASE WHEN end_reason = 'finish' THEN time_cs END, end_reason IN ('idle', 'hidden'), received_at
  FROM race_attempts
  WHERE received_at >= (SELECT value - 300 FROM play_totals WHERE key = 'attempts_start' AND NOT EXISTS (SELECT 1 FROM play_totals WHERE key = 'through'));
INSERT OR IGNORE INTO attempt_folds
  SELECT attempt_id, day, course, input_type, COALESCE(person, ''), 0, NULL, 1, received_at
  FROM race_attempts
  WHERE day >= (SELECT date('now', '-7 days') WHERE NOT EXISTS (SELECT 1 FROM play_totals WHERE key = 'through')) AND end_reason IN ('idle', 'hidden');

INSERT INTO play_totals (key, value)
  SELECT 'players', COUNT(*) FROM play_players WHERE player_id >= (SELECT '' WHERE NOT EXISTS (SELECT 1 FROM play_totals WHERE key = 'through'))
  UNION ALL SELECT 'racers', COUNT(*) FROM play_players WHERE challenges > 0 AND player_id >= (SELECT '' WHERE NOT EXISTS (SELECT 1 FROM play_totals WHERE key = 'through'))
  ON CONFLICT(key) DO UPDATE SET value = excluded.value WHERE NOT EXISTS (SELECT 1 FROM play_totals WHERE key = 'through');
-- Last: the fill is done, and the Worker reads on from where it began.
INSERT INTO play_totals (key, value)
  SELECT 'attempts_through', value FROM play_totals
  WHERE key = 'attempts_start' AND NOT EXISTS (SELECT 1 FROM play_totals WHERE key = 'through')
  ON CONFLICT(key) DO UPDATE SET value = excluded.value;
INSERT INTO play_totals (key, value)
  SELECT 'through', value FROM play_totals WHERE key = 'start' AND true
  ON CONFLICT(key) DO NOTHING;
