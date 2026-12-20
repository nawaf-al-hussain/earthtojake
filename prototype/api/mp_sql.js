// Shared SQL for the multiplayer presence API.
//
// Imported by BOTH the deployed handler (api/mp.js) and the PGlite
// differential test (scripts/mp_sql_diff_test.mjs) so the SQL that is
// tested locally is byte-identical to the SQL that ships to Neon.
//
// The tick used to be 4 sequential queries per presence POST (count, upsert,
// epoch, roster select) — ~55 ms of the client's ping-pong cadence on Neon.
// mp_tick() folds the whole tick into ONE database round trip.

export const PRESENCE_TTL = "12 seconds"; // absent this long == gone
export const GC_TTL = "90 seconds";       // actually delete rows this old
export const MAX_PLAYERS = 12;

export const TABLES_SQL = `
    create table if not exists mp_presence (
      room  text not null,
      pid   text not null,
      name  text not null default '',
      color text not null default 'e85d4a',
      s     jsonb not null default '{}'::jsonb,
      ts    timestamptz not null default now(),
      primary key (room, pid)
    )`;
export const INDEX_SQL = `
    create index if not exists mp_presence_room_ts on mp_presence (room, ts desc)`;
export const ROOMS_SQL = `
    create table if not exists mp_rooms (
      room text primary key,
      t0   timestamptz not null default now()
    )`;

// ONE-ROUND-TRIP TICK. Semantics identical to the 4-query handler it replaced:
//   • room world-clock anchor (earliest t0 wins; room dies with its last player)
//   • room cap: an overflowing joiner does NOT take a row — waiters can never
//     flicker into the incumbents' rosters as phantom ghosts (they still
//     receive the roster and spectate with full=true)
//   • self upsert (validation already happened in Node; p_s is trusted JSON)
//   • roster read: everyone else alive, newest first, same wire shape
//     {pid,name,color,s,age} as the old rowOf() (age in ms, computed from the
//     DB clock — one clock source instead of Node-vs-DB)
//   • opportunistic GC at the old 2% sampling (p_gc exists so the test can
//     force it; production calls omit it → default 0.02)
export const TICK_FN_SQL = `
    create or replace function mp_tick(
      p_room text, p_pid text, p_name text, p_color text, p_s jsonb,
      p_gc double precision default 0.02
    ) returns jsonb as $fn$
    declare
      v_age  double precision;
      v_n    int;
      v_rows jsonb;
    begin
      insert into mp_rooms (room, t0) values (p_room, now())
      on conflict (room) do update set t0 = least(mp_rooms.t0, excluded.t0)
      returning extract(epoch from (now() - t0))::float8 into v_age;

      select count(*)::int into v_n from mp_presence
       where room = p_room and pid <> p_pid
         and ts > now() - interval '${PRESENCE_TTL}';

      if v_n < ${MAX_PLAYERS} then
        insert into mp_presence (room, pid, name, color, s, ts)
        values (p_room, p_pid, p_name, p_color, p_s, now())
        on conflict (room, pid) do update
          set name = excluded.name, color = excluded.color, s = excluded.s, ts = now();
      end if;

      select coalesce(jsonb_agg(r.j), '[]'::jsonb) into v_rows
      from (
        select jsonb_build_object(
                 'pid',  w.pid, 'name', w.name, 'color', w.color, 's', w.s,
                 'age', greatest(0, round(extract(epoch from (now() - w.ts)) * 1000))::int
               ) as j
        from (
          select pid, name, color, s, ts from mp_presence
           where room = p_room and pid <> p_pid
             and ts > now() - interval '${PRESENCE_TTL}'
           order by ts desc limit ${MAX_PLAYERS}
        ) w
      ) r;

      if p_gc > 0 and random() < p_gc then
        delete from mp_presence where ts < now() - interval '${GC_TTL}';
        delete from mp_rooms r where not exists (
          select 1 from mp_presence p
           where p.room = r.room and p.ts > now() - interval '${PRESENCE_TTL}');
      end if;

      return jsonb_build_object('full', v_n >= ${MAX_PLAYERS}, 'age', v_age, 'players', v_rows);
    end;
    $fn$ language plpgsql`;
