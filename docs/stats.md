# Moving the play records to their own database

A site that has run with one D1 database (`PLAY`) holds both the race and the
play records there. This moves the play records and their totals to a second
database (`STATS`) without counting anything twice or losing anything, while
the game stays up. It takes three deploys at most and one copy, which reads
the first database a small page at a time over the D1 HTTP API.

What moves: `play_sessions`, `race_attempts`, `load_counts`, `play_players`,
`player_days`, `play_day_totals`, `attempt_days`, `attempt_folds`,
`history_archive` and `play_totals`. What stays: `race_times`, `race_names`,
`race_boards`, `race_keys`, `race_bans`, `race_owners`, `race_stats`,
`community_courses`. The moved tables also stay in `PLAY`, unread, until you
drop them.

The copy needs `CLOUDFLARE_API_TOKEN` (with D1 edit) and
`CLOUDFLARE_ACCOUNT_ID` in the environment. `node scripts/stats-move.mjs
--help` lists its steps and options. Below, `PLAY_ID` and `STATS_ID` are the
two databases' IDs.

## 1. Batches first

Bind the `TALLY` Durable Object (`durable_objects` and `migrations` in
`wrangler.jsonc`) and deploy, without `STATS`. Reports now go into `PLAY` a few
seconds late, in batches. Check that `/play`, `/play/attempt` and `/vitals`
answer 204 and that `play_sessions` takes rows:

```sh
npx wrangler d1 execute swing-play --remote --command "SELECT MAX(updated_at) FROM play_sessions"
```

To go back: set `"BUFFER": "off"` in `vars` and deploy. (A deploy without the
class would need a migration that deletes it.)

## 2. The new database

```sh
npx wrangler d1 create swing-stats
node scripts/stats-move.mjs schema > out/stats-schema.sql
npx wrangler d1 execute swing-stats --remote --file out/stats-schema.sql
```

The schema has the totals' tables without `history.sql`'s fill, so the
schedule leaves them alone until the copy brings `play_totals`, last.

## 3. The move

Add `STATS` to `d1_databases` and deploy. Note the time, in Unix seconds
(`date +%s`): it is `MOVED` below. From here the play records go to `STATS`,
the count of who is playing is kept there (`live_stats`), and the schedule's
pass keeps the totals there and copies the leaderboard's two counts into
`PLAY`'s `race_stats`, never lower. Until the copy is done that pass changes
nothing, and the counts on the board stay as they were.

## 4. The copy

Wait until `PLAY` takes no more play records (exit 0), then copy:

```sh
node scripts/stats-move.mjs quiet --from PLAY_ID
node scripts/stats-move.mjs copy --from PLAY_ID --to STATS_ID --state out/stats-move.json
node scripts/stats-move.mjs verify --from PLAY_ID --to STATS_ID --state out/stats-move.json
```

`copy` reads each table in key order, `--rows` at a time (500), waiting
`--pace` milliseconds (500) before each request, and waits longer when D1 is
busy. Stopped, it goes on from where the state file says; run again, it
changes nothing. A record that `STATS` took since the move is merged with
`PLAY`'s copy as the Worker merges reports: the later report wins, and the
day and start come from the first. `PLAY`'s load tallies are set aside in
`load_counts_moved`, then added to `STATS`'s in one transaction, once.
`play_totals` goes last, after every row of the totals is counted on both
sides: the next scheduled pass reads every record changed since `PLAY`'s last
pass, and from then on the totals are kept in `STATS`.

`verify` checks every day's records and tallies, the totals and the board's
counts. On the day of the move up to 800 different error messages may be
kept (400 on each side).

Anything outside the Worker that reads the moved tables, or `race_stats`'
`live` row, now reads `STATS` (`live_stats` for `live`).

## Going back

Within a week of the move (the totals' passes look back seven days):

1. Deploy without `STATS` and without `triggers`. Records go to `PLAY` again.
2. Copy back what `STATS` took since the move, oldest first:
   ```sh
   node scripts/stats-move.mjs reverse --from PLAY_ID --to STATS_ID --since MOVED --state out/stats-back.json
   ```
3. Deploy with `triggers` again. `PLAY`'s first pass reads everything since
   its last one, before the move, and its totals are as if nothing had moved.

The load tallies are copied back once (less what was moved from `PLAY`); a
second run refuses.
