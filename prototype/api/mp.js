// /api/mp — ghost-city presence endpoint for the multiplayer mod.
//
// One round trip per tick: the client POSTs its own state and receives the
// other players in the room in the same response (halves the request count
// on serverless). Room + pid are the key; rows older than PRESENCE_TTL are
// dead players and are garbage-collected opportunistically.
//
// LATENCY — why the whole tick is one SQL call: the client transports with a
// strict ping-pong (one request in flight), so every millisecond of handler
// time IS snapshot-cadence time for both players. The tick used to be 4
// sequential Neon round trips (count, upsert, epoch, roster) ≈ 55 ms of
// server cost; the single plpgsql mp_tick() call is 1 round trip ≈ 20 ms —
// a direct ~35 ms cut from every snapshot interval on every client. The SQL
// lives in ./mp_sql.js, which is also imported by the PGlite differential
// test, so the tested SQL is byte-identical to the deployed SQL.
//
// Env: DATABASE_URL (Neon Postgres, pooled connection string).
// Tables + function are created on first use, so no migration step.

import pg from "pg";
import {
  TABLES_SQL, INDEX_SQL, ROOMS_SQL, TICK_FN_SQL,
} from "./mp_sql.js";

const MAX_BODY = 4096;

let pool = null;
let schemaReady = false; // one cold-start migration per lambda instance
function db() {
  if (!pool) {
    pool = new pg.Pool({
      connectionString: process.env.DATABASE_URL,
      max: 3,
      idleTimeoutMillis: 15000,
      connectionTimeoutMillis: 8000,
      ssl: /localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL || "")
        ? false                              // local wire-protocol test servers have no TLS
        : { rejectUnauthorized: false },     // Neon requires TLS; verify CA not needed here
    });
  }
  return pool;
}

async function ensureSchema(client) {
  if (schemaReady) return; // cuts the migration off every presence tick
  await client.query(TABLES_SQL);
  await client.query(INDEX_SQL);
  await client.query(ROOMS_SQL);
  await client.query(TICK_FN_SQL);
  schemaReady = true;
}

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
        // the whole tick in one DB round trip: room-clock anchor, cap check
        // (an overflowing joiner takes NO row — waiters can't flicker into the
        // incumbents' rosters), self upsert, roster read, 2%-sampled GC.
        const r = await client.query(
          `select mp_tick($1, $2, $3, $4, $5) as t`,
          [room, pid, name, color, JSON.stringify(state)]);
        // node-pg parses jsonb into objects; a driver that returns text just
        // gets parsed here — the tick payload must be an object either way
        const t = typeof r.rows[0].t === "string" ? JSON.parse(r.rows[0].t) : r.rows[0].t;
        const ageS = Number(t.age);
        const age = Number.isFinite(ageS) && ageS >= 0 ? Math.round(ageS * 1000) / 1000 : null;
        const players = (t.players || []).map((pr) => ({
          pid: pr.pid, name: pr.name, color: pr.color,
          s: typeof pr.s === "string" ? JSON.parse(pr.s) : pr.s,
          age: Math.max(0, Math.round(Number(pr.age) || 0)),
        }));
        // age: seconds since the room's world clock started. Clients render
        // the ambient city at this clock so everyone sees the same traffic.
        // (also present on room-full responses now — a spectator's ambient
        // city gets the room clock too)
        return res.status(200).json({ now: Date.now(), full: !!t.full, age, players });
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
            where room = $1 and ts > now() - interval '12 seconds'
            order by ts desc limit 12`, [room]);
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
