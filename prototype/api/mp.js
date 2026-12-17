// /api/mp — ghost-city presence endpoint for the multiplayer mod.
//
// One round trip per tick: the client POSTs its own state and receives the
// other players in the room in the same response (halves the request count
// on serverless). Room + pid are the key; rows older than PRESENCE_TTL are
// dead players and are garbage-collected opportunistically.
//
// Env: DATABASE_URL (Neon Postgres, pooled connection string).
// Table is created on first use, so no migration step.

import pg from "pg";

const PRESENCE_TTL = "12 seconds"; // absent this long == gone
const GC_TTL = "90 seconds";       // actually delete rows this old
const MAX_BODY = 4096;
const MAX_PLAYERS = 12;

let pool = null;
let schemaReady = false; // one cold-start migration per lambda instance
function db() {
  if (!pool) {
    pool = new pg.Pool({
      connectionString: process.env.DATABASE_URL,
      max: 3,
      idleTimeoutMillis: 15000,
      connectionTimeoutMillis: 8000,
      ssl: { rejectUnauthorized: false }, // Neon requires TLS; verify CA not needed here
    });
  }
  return pool;
}

async function ensureSchema(client) {
  if (schemaReady) return; // cuts 2 round trips off every presence tick
  await client.query(`
    create table if not exists mp_presence (
      room  text not null,
      pid   text not null,
      name  text not null default '',
      color text not null default 'e85d4a',
      s     jsonb not null default '{}'::jsonb,
      ts    timestamptz not null default now(),
      primary key (room, pid)
    )`);
  await client.query(
    `create index if not exists mp_presence_room_ts on mp_presence (room, ts desc)`);
  // per-room world clock: every client simulates the ambient city (traffic,
  // pedestrians, sky, water) at (server now - t0) so two players that booted
  // minutes apart still see the SAME cars at the SAME places
  await client.query(`
    create table if not exists mp_rooms (
      room text primary key,
      t0   timestamptz not null default now()
    )`);
  schemaReady = true;
}

// Room age in one round trip: upsert-if-absent + always RETURN the stored
// row (do update + least() keeps the original t0 while forcing a return).
// extract() returns NUMERIC on Postgres 14+ (pg delivers it as a string) —
// cast to double precision so node-pg gives a real JS number.
const ROOM_EPOCH_SQL = `
  insert into mp_rooms (room, t0) values ($1, now())
  on conflict (room) do update set t0 = least(mp_rooms.t0, excluded.t0)
  returning extract(epoch from (now() - t0))::float8 as age_s`;

function clean(v, max) {
  return typeof v === "string" ? v.replace(/[^\x20-\x7e]/g, "").slice(0, max) : "";
}

function rowOf(r) {
  return {
    pid: r.pid, name: r.name, color: r.color,
    s: typeof r.s === "string" ? JSON.parse(r.s) : r.s,
    age: Math.max(0, Math.round(Date.now() - new Date(r.ts).getTime())),
  };
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (!process.env.DATABASE_URL) {
    return res.status(503).json({ error: "DATABASE_URL not configured" });
  }
  try {
    if (req.method === "POST") {
      let body = "";
      for await (const c of req) {
        body += c;
        if (body.length > MAX_BODY) { body = ""; break; }
      }
      let j;
      try { j = JSON.parse(body || "{}"); } catch { return res.status(400).json({ error: "bad json" }); }
      const room = clean(j.room, 24) || "plaza";
      const pid = clean(j.pid, 32);
      const name = clean(j.name, 20);
      const color = clean(j.color, 8).replace(/[^0-9a-f]/gi, "") || "e85d4a";
      if (!pid) return res.status(400).json({ error: "pid required" });
      const s = j.s && typeof j.s === "object" ? j.s : {};
      // chat & emotes ride the same row: emote ids are small ints, chat text is
      // printable-ASCII only (clean()), and q is a per-client monotonic sequence
      // so receivers bubble each message exactly once
      const em = j.em && typeof j.em === "object" ? {
        i: Math.max(0, Math.min(5, Math.floor(Number(j.em.i) || 0))),
        q: Math.max(0, Math.min(1e9, Math.floor(Number(j.em.q) || 0))),
      } : null;
      const chat = j.chat && typeof j.chat === "object" ? {
        t: clean(j.chat.t, 48),
        q: Math.max(0, Math.min(1e9, Math.floor(Number(j.chat.q) || 0))),
      } : null;
      // keep the state packet small: numbers only (+ optional em/chat)
      const state = {
        p: Array.isArray(s.p) ? s.p.map(Number).slice(0, 3) : [0, 0, 0],
        v: Array.isArray(s.v) ? s.v.map(Number).slice(0, 3) : [0, 0, 0],
        yaw: Number(s.yaw) || 0,
        run: Number(s.run) || 0,
        m: clean(s.m, 8) || "ground",
        a: Array.isArray(s.a) ? s.a.map(Number).slice(0, 3) : null,
        // swing channel: gripping hand (±1), rope tension 0..1, dive flag,
        // ground clearance (units, capped by the motor at 150), and seconds
        // to touchdown (99 == none/∞) — the receiver's pose math reads these
        h: Math.max(-1, Math.min(1, Math.round(Number(s.h) || 0))),
        tn: Math.max(0, Math.min(1, Number(s.tn) || 0)),
        dv: s.dv ? 1 : 0,
        cl: Math.max(0, Math.min(150, Math.round(Number(s.cl) || 0))),
        td: Math.max(0, Math.min(99, Math.round((Number(s.td) || 0) * 100) / 100)),
      };
      if (em) state.em = em;
      if (chat && chat.t) state.chat = chat;

      const client = await db().connect();
      try {
        await ensureSchema(client);
        // room cap: 12 players max. An overflowing joiner is told `full` and
        // does NOT take a row — waiters can never flicker into the incumbents'
        // rosters as phantom ghosts. They still receive the incumbents (they
        // spectate the room) and slow-poll until a spot frees (TTL expiry).
        const cnt = await client.query(
          `select count(*)::int as n from mp_presence
            where room = $1 and pid <> $2 and ts > now() - interval '${PRESENCE_TTL}'`,
          [room, pid]);
        if (cnt.rows[0].n >= MAX_PLAYERS) {
          const roomies = await client.query(
            `select pid, name, color, s, ts from mp_presence
              where room = $1 and pid <> $2 and ts > now() - interval '${PRESENCE_TTL}'
              order by ts desc limit ${MAX_PLAYERS}`,
            [room, pid]);
          return res.status(200).json({ now: Date.now(), full: true, players: roomies.rows.map(rowOf) });
        }
        await client.query(
          `insert into mp_presence (room, pid, name, color, s, ts)
           values ($1,$2,$3,$4,$5, now())
           on conflict (room, pid) do update
             set name = excluded.name, color = excluded.color, s = excluded.s, ts = now()`,
          [room, pid, name, color, JSON.stringify(state)]);
        // garbage-collect opportunistically — sampling keeps the hot path
        // lean now that clients tick every 150 ms. Rooms die with their last
        // player: a room that goes quiet resets its world clock on next join.
        if (Math.random() < 0.02) {
          await client.query(`delete from mp_presence where ts < now() - interval '${GC_TTL}'`);
          await client.query(
            `delete from mp_rooms r where not exists (
               select 1 from mp_presence p
                where p.room = r.room and p.ts > now() - interval '${PRESENCE_TTL}')`);
        }
        const epoch = await client.query(ROOM_EPOCH_SQL, [room]);
        const ageS = Number(epoch.rows[0]?.age_s);
        const age = Number.isFinite(ageS) && ageS >= 0 ? Math.round(ageS * 1000) / 1000 : null;
        const others = await client.query(
          `select pid, name, color, s, ts from mp_presence
            where room = $1 and pid <> $2 and ts > now() - interval '${PRESENCE_TTL}'
            order by ts desc limit ${MAX_PLAYERS}`,
          [room, pid]);
        // age: seconds since the room's world clock started. Clients render
        // the ambient city at this clock so everyone sees the same traffic.
        return res.status(200).json({ now: Date.now(), age, players: others.rows.map(rowOf) });
      } finally {
        client.release();
      }
    }

    if (req.method === "GET") {
      const url = new URL(req.url, "http://x");
      const room = clean(url.searchParams.get("room"), 24) || "plaza";
      const client = await db().connect();
      try {
        await ensureSchema(client);
        const rows = await client.query(
          `select pid, name, color, s, ts from mp_presence
            where room = $1 and ts > now() - interval '${PRESENCE_TTL}'
            order by ts desc limit ${MAX_PLAYERS}`, [room]);
        return res.status(200).json({ now: Date.now(), players: rows.rows.map(rowOf) });
      } finally {
        client.release();
      }
    }

    return res.status(405).json({ error: "method" });
  } catch (err) {
    console.error("[mp]", err?.message || err);
    return res.status(500).json({ error: "mp failure" });
  }
}
