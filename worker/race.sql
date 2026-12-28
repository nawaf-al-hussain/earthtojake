-- Leaderboard for the race. Apply to the same database as play.sql.
-- One row per browser, per course version, per board. `board` is a UTC date
-- for that day's times, or 'all' for the all-time list. `physics` is the
-- movement's version (PHYSICS_VERSION in motor.js) the row's time was set
-- on, or NULL when not known: every row from before it was recorded was
-- set on 2.5. A change of physics keeps the boards.
CREATE TABLE IF NOT EXISTS race_times (
  route TEXT NOT NULL,
  board TEXT NOT NULL,
  player_id TEXT NOT NULL,
  name TEXT NOT NULL,
  time_cs INTEGER NOT NULL,
  splits TEXT NOT NULL,
  input_type TEXT NOT NULL,
  run TEXT NOT NULL,
  hidden INTEGER NOT NULL DEFAULT 0,
  set_at INTEGER NOT NULL,
  changed_at INTEGER NOT NULL,
  physics TEXT,
  PRIMARY KEY (route, board, player_id)
);
-- A database made before rows recorded their physics: add the column once.
-- ALTER TABLE race_times ADD COLUMN physics TEXT;
CREATE INDEX IF NOT EXISTS race_players ON race_times(player_id);
-- Old daily boards, for their clearing, whatever the course.
CREATE INDEX IF NOT EXISTS race_days ON race_times(board);
-- A name's rows on a board, read as the boards read names: lower case
-- without spaces, `_` or `-` (plain() in names.js gives the same key for
-- every stored name).
CREATE INDEX IF NOT EXISTS race_who ON race_times(route, board, lower(replace(replace(replace(name,' ',''),'_',''),'-','')), hidden, time_cs, set_at);
-- A database made before race_names also has an index nothing reads now.
-- Once the Worker that reads race_names is live, drop it:
-- DROP INDEX IF EXISTS race_board;

-- What a board shows, kept by the database itself as race_times changes, so
-- a board, a rank and a board's count read only what they return. One row
-- per name on each board (`who`, the name as the boards read it): the best
-- visible time under the name, the earliest set first on a tie, spelled as
-- that row is. A hidden row is left out, so a name's other rows still show.
CREATE TABLE IF NOT EXISTS race_names (
  route TEXT NOT NULL,
  board TEXT NOT NULL,
  who TEXT NOT NULL,
  name TEXT NOT NULL,
  time_cs INTEGER NOT NULL,
  set_at INTEGER NOT NULL,
  PRIMARY KEY (route, board, who)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS race_rank ON race_names(route, board, time_cs, set_at, who);
-- How many names each board holds, the count shown with it.
CREATE TABLE IF NOT EXISTS race_boards (route TEXT NOT NULL, board TEXT NOT NULL, names INTEGER NOT NULL,
  PRIMARY KEY (route, board)) WITHOUT ROWID;
-- Whatever writes race_times (a run, a new name, a row hidden or shown by
-- hand, a cleared day), each name it touches is read again from its own rows
-- through race_who, and its row in race_names written only if it changed.
CREATE TRIGGER IF NOT EXISTS race_names_insert AFTER INSERT ON race_times WHEN NEW.hidden=0 BEGIN
  INSERT INTO race_names (route,board,who,name,time_cs,set_at)
    SELECT route,board,lower(replace(replace(replace(name,' ',''),'_',''),'-','')),name,time_cs,set_at FROM race_times
    WHERE route=NEW.route AND board=NEW.board AND lower(replace(replace(replace(name,' ',''),'_',''),'-',''))=lower(replace(replace(replace(NEW.name,' ',''),'_',''),'-','')) AND hidden=0
    ORDER BY time_cs,set_at,player_id LIMIT 1
    ON CONFLICT(route,board,who) DO UPDATE SET name=excluded.name,time_cs=excluded.time_cs,set_at=excluded.set_at
    WHERE (name,time_cs,set_at) IS NOT (excluded.name,excluded.time_cs,excluded.set_at);
END;
CREATE TRIGGER IF NOT EXISTS race_names_update AFTER UPDATE OF route,board,player_id,name,hidden,time_cs,set_at ON race_times
  WHEN (OLD.hidden=0 OR NEW.hidden=0) AND (OLD.route,OLD.board,OLD.player_id,OLD.name,OLD.hidden,OLD.time_cs,OLD.set_at)
    IS NOT (NEW.route,NEW.board,NEW.player_id,NEW.name,NEW.hidden,NEW.time_cs,NEW.set_at) BEGIN
  INSERT INTO race_names (route,board,who,name,time_cs,set_at)
    SELECT route,board,lower(replace(replace(replace(name,' ',''),'_',''),'-','')),name,time_cs,set_at FROM race_times
    WHERE route=NEW.route AND board=NEW.board AND lower(replace(replace(replace(name,' ',''),'_',''),'-',''))=lower(replace(replace(replace(NEW.name,' ',''),'_',''),'-','')) AND hidden=0
    ORDER BY time_cs,set_at,player_id LIMIT 1
    ON CONFLICT(route,board,who) DO UPDATE SET name=excluded.name,time_cs=excluded.time_cs,set_at=excluded.set_at
    WHERE (name,time_cs,set_at) IS NOT (excluded.name,excluded.time_cs,excluded.set_at);
  DELETE FROM race_names WHERE route=NEW.route AND board=NEW.board AND who=lower(replace(replace(replace(NEW.name,' ',''),'_',''),'-',''))
    AND NOT EXISTS (SELECT 1 FROM race_times WHERE route=NEW.route AND board=NEW.board AND lower(replace(replace(replace(name,' ',''),'_',''),'-',''))=lower(replace(replace(replace(NEW.name,' ',''),'_',''),'-','')) AND hidden=0);
END;
CREATE TRIGGER IF NOT EXISTS race_names_leave AFTER UPDATE OF route,board,name ON race_times
  WHEN OLD.hidden=0 AND (OLD.route,OLD.board,lower(replace(replace(replace(OLD.name,' ',''),'_',''),'-',''))) IS NOT (NEW.route,NEW.board,lower(replace(replace(replace(NEW.name,' ',''),'_',''),'-',''))) BEGIN
  INSERT INTO race_names (route,board,who,name,time_cs,set_at)
    SELECT route,board,lower(replace(replace(replace(name,' ',''),'_',''),'-','')),name,time_cs,set_at FROM race_times
    WHERE route=OLD.route AND board=OLD.board AND lower(replace(replace(replace(name,' ',''),'_',''),'-',''))=lower(replace(replace(replace(OLD.name,' ',''),'_',''),'-','')) AND hidden=0
    ORDER BY time_cs,set_at,player_id LIMIT 1
    ON CONFLICT(route,board,who) DO UPDATE SET name=excluded.name,time_cs=excluded.time_cs,set_at=excluded.set_at
    WHERE (name,time_cs,set_at) IS NOT (excluded.name,excluded.time_cs,excluded.set_at);
  DELETE FROM race_names WHERE route=OLD.route AND board=OLD.board AND who=lower(replace(replace(replace(OLD.name,' ',''),'_',''),'-',''))
    AND NOT EXISTS (SELECT 1 FROM race_times WHERE route=OLD.route AND board=OLD.board AND lower(replace(replace(replace(name,' ',''),'_',''),'-',''))=lower(replace(replace(replace(OLD.name,' ',''),'_',''),'-','')) AND hidden=0);
END;
CREATE TRIGGER IF NOT EXISTS race_names_delete AFTER DELETE ON race_times WHEN OLD.hidden=0 BEGIN
  INSERT INTO race_names (route,board,who,name,time_cs,set_at)
    SELECT route,board,lower(replace(replace(replace(name,' ',''),'_',''),'-','')),name,time_cs,set_at FROM race_times
    WHERE route=OLD.route AND board=OLD.board AND lower(replace(replace(replace(name,' ',''),'_',''),'-',''))=lower(replace(replace(replace(OLD.name,' ',''),'_',''),'-','')) AND hidden=0
    ORDER BY time_cs,set_at,player_id LIMIT 1
    ON CONFLICT(route,board,who) DO UPDATE SET name=excluded.name,time_cs=excluded.time_cs,set_at=excluded.set_at
    WHERE (name,time_cs,set_at) IS NOT (excluded.name,excluded.time_cs,excluded.set_at);
  DELETE FROM race_names WHERE route=OLD.route AND board=OLD.board AND who=lower(replace(replace(replace(OLD.name,' ',''),'_',''),'-',''))
    AND NOT EXISTS (SELECT 1 FROM race_times WHERE route=OLD.route AND board=OLD.board AND lower(replace(replace(replace(name,' ',''),'_',''),'-',''))=lower(replace(replace(replace(OLD.name,' ',''),'_',''),'-','')) AND hidden=0);
END;
-- A database made before race_names: fill it from the stored times. Applied
-- again it changes nothing, or mends what differs.
INSERT INTO race_names (route,board,who,name,time_cs,set_at)
  SELECT route,board,who,name,time_cs,set_at FROM (SELECT route,board,lower(replace(replace(replace(name,' ',''),'_',''),'-','')) AS who,name,time_cs,set_at,
    ROW_NUMBER() OVER (PARTITION BY route,board,lower(replace(replace(replace(name,' ',''),'_',''),'-','')) ORDER BY time_cs,set_at,player_id) AS n
    FROM race_times WHERE hidden=0) WHERE n=1
  ON CONFLICT(route,board,who) DO UPDATE SET name=excluded.name,time_cs=excluded.time_cs,set_at=excluded.set_at
  WHERE (name,time_cs,set_at) IS NOT (excluded.name,excluded.time_cs,excluded.set_at);
DELETE FROM race_names WHERE (route,board,who) NOT IN
  (SELECT route,board,lower(replace(replace(replace(name,' ',''),'_',''),'-','')) FROM race_times WHERE hidden=0);
-- The counts follow race_names from here on.
CREATE TRIGGER IF NOT EXISTS race_boards_add AFTER INSERT ON race_names BEGIN
  INSERT INTO race_boards (route,board,names) VALUES (NEW.route,NEW.board,1)
    ON CONFLICT(route,board) DO UPDATE SET names=names+1;
END;
CREATE TRIGGER IF NOT EXISTS race_boards_drop AFTER DELETE ON race_names BEGIN
  UPDATE race_boards SET names=names-1 WHERE route=OLD.route AND board=OLD.board;
  DELETE FROM race_boards WHERE route=OLD.route AND board=OLD.board AND names<1;
END;
INSERT INTO race_boards (route,board,names) SELECT route,board,COUNT(*) FROM race_names WHERE true GROUP BY route,board
  ON CONFLICT(route,board) DO UPDATE SET names=excluded.names WHERE names<>excluded.names;
DELETE FROM race_boards WHERE NOT EXISTS (SELECT 1 FROM race_names WHERE route=race_boards.route AND board=race_boards.board);
-- Names and browsers the owner has turned away. See "Moderation" in README.md.
CREATE TABLE IF NOT EXISTS race_bans (entry TEXT PRIMARY KEY) WITHOUT ROWID;
-- The key that signs start tokens. Made by the Worker on first use.
CREATE TABLE IF NOT EXISTS race_keys (name TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
-- Players who may use a reserved name (see names.js), by hashed browser ID.
-- Everyone else is refused those names. Rows are added by hand.
CREATE TABLE IF NOT EXISTS race_owners (player_id TEXT NOT NULL, name TEXT NOT NULL, PRIMARY KEY (player_id, name)) WITHOUT ROWID;
-- Totals sent with the board, recounted on a schedule (see "Race
-- leaderboard" in README.md) so a board read only looks them up.
-- 'racers': browsers that have started a race, and 'players': browsers
-- that have played at all, kept up from play_players (history.sql).
-- 'live': the number playing now, counted at most every ten seconds (live.js).
CREATE TABLE IF NOT EXISTS race_stats (key TEXT PRIMARY KEY, value INTEGER NOT NULL, at INTEGER NOT NULL) WITHOUT ROWID;

-- The ghost of a best run: the replay that rode it, one per browser per
-- course, and only ever a strict all-time improvement (the Worker checks
-- the run against its own before it writes). `who` is the row's name as
-- plain() reads it, so a board row can ask for the ghost beside it; the
-- row serves only while it is still that browser's best visible time.
CREATE TABLE IF NOT EXISTS race_replays (route TEXT NOT NULL, player_id TEXT NOT NULL,
  who TEXT NOT NULL, name TEXT NOT NULL, time_cs INTEGER NOT NULL, set_at INTEGER NOT NULL,
  data TEXT NOT NULL, PRIMARY KEY (route, player_id)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS race_replays_who ON race_replays (route, who, time_cs);
