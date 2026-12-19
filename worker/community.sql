-- Community courses: the courses players publish from the course maker,
-- on one list for every city. Apply to the same database as race.sql,
-- after it: each published course keeps its board in race_times, under its
-- own key (c- and its id), and the counts below are read from there. Safe
-- to run again: it adds only what is missing, then counts afresh.
--
-- One row per course. `code` is the course as its link writes it
-- (src/game/courses/code.js), so the same course is one row while it is
-- up. `player_id` is the publishing browser's ID hashed as race_times
-- hashes it, and `author_name` its name on the boards, kept in step when
-- it changes. `finishers` counts the browsers on its all-time board that
-- are on show, one each however many runs, kept by the Worker as each
-- one's first run goes on. A row with `hidden` 1 is one we took off the
-- list, and `deleted` 1 one its author took down, when they could: either is
-- left off the list and its board stops answering. Both rows stay.
CREATE TABLE IF NOT EXISTS community_courses (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL,
  city TEXT NOT NULL,
  name TEXT NOT NULL,
  player_id TEXT NOT NULL,
  author_name TEXT NOT NULL,
  orbs INTEGER NOT NULL,
  finishers INTEGER NOT NULL DEFAULT 0,
  hidden INTEGER NOT NULL DEFAULT 0,
  deleted INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
) WITHOUT ROWID;
-- The same course is on the list once; once its author takes it down, it
-- can be published afresh.
CREATE UNIQUE INDEX IF NOT EXISTS community_codes ON community_courses(code) WHERE deleted = 0;
-- The list, read in its order: most finished first, then newest.
DROP INDEX IF EXISTS community_list;
CREATE INDEX IF NOT EXISTS community_ranked ON community_courses(hidden, deleted, finishers DESC, created_at DESC, id DESC);
-- What one browser has published, for its limits.
CREATE INDEX IF NOT EXISTS community_authors ON community_courses(player_id, created_at);
-- The same count for each city's own course, its main course on the list,
-- kept in race_stats under 'finished:' and the course's key. Counted here
-- from the all-time boards; the Worker adds each first finish after that.
INSERT INTO race_stats (key, value, at)
  SELECT 'finished:' || route, COUNT(*), CAST(strftime('%s', 'now') AS INTEGER)
  FROM race_times WHERE board = 'all' AND hidden = 0 AND route NOT LIKE 'c-%' GROUP BY route
  ON CONFLICT(key) DO UPDATE SET value = excluded.value, at = excluded.at;
UPDATE community_courses SET finishers =
  (SELECT COUNT(*) FROM race_times WHERE route = 'c-' || community_courses.id AND board = 'all' AND hidden = 0);
