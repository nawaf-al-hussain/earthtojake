-- The play records' own database (the Worker's STATS binding), apart from
-- the race's (PLAY): a burst of play reports never holds up a race time or
-- a board. It holds what play.sql, vitals.sql, attempts.sql and history.sql
-- make, and this:
--
--   live_stats  the count of who is playing now, stored as race_stats
--               stores it in a database without STATS (live.js).
--
-- A new, empty STATS database: apply play.sql, vitals.sql, attempts.sql,
-- history.sql and this file. To move the records of a database that has
-- them, see docs/stats.md: there history.sql is applied without its fill,
-- and the totals are copied.
CREATE TABLE IF NOT EXISTS live_stats (
  key TEXT PRIMARY KEY,
  value INTEGER NOT NULL,
  at INTEGER NOT NULL
);
