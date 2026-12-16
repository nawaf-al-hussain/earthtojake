#!/usr/bin/env node
// Local multiplayer test server — mirrors the deployed architecture:
//   • static files from prototype/public (same paths as Vercel serves)
//   • POST/GET /api/mp with the exact response shape of prototype/api/mp.js
// Uses an in-memory presence store when DATABASE_URL is unset (client-logic
// validation without a database), or real Postgres when set (SQL validation).
import http from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
const ROOT = process.argv[2] || new URL("../../prototype/public", import.meta.url).pathname;
const PORT = Number(process.env.MP_PORT || 8800);
const TTL = 12000, GC = 90000, MAX_PLAYERS = 12;
const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css",
  ".woff2": "font/woff2", ".mp3": "audio/mpeg", ".bin": "application/octet-stream",
  ".glb": "model/gltf-binary", ".png": "image/png", ".jpg": "image/jpeg", ".json": "application/json" };

const mem = new Map(); // room|pid -> {room,pid,name,color,s,ts}
const DB_URL = (process.env.DATABASE_URL || "").startsWith("postgres") ? process.env.DATABASE_URL : null;

let pgpool = null, schemaDone = null;
async function db() {
  if (!pgpool) {
    const pg = (await import("pg")).default;
    pgpool = new pg.Pool({ connectionString: DB_URL, max: 3,
      ssl: { rejectUnauthorized: false } });
    schemaDone = pgpool.query(`create table if not exists mp_presence (
      room text not null, pid text not null, name text not null default '',
      color text not null default 'e85d4a', s jsonb not null default '{}'::jsonb,
      ts timestamptz not null default now(), primary key (room, pid))`)
      .then(() => pgpool.query(`create index if not exists mp_presence_room_ts on mp_presence (room, ts desc)`));
  }
  await schemaDone;
  return pgpool;
}

async function pgUpsert(room, pid, name, color, s) {
  const c = await db();
  // room cap mirrors api/mp.js: overflowing joiners get `full` and NO row
  const cnt = await c.query(`select count(*)::int as n from mp_presence
    where room=$1 and pid<>$2 and ts > now() - interval '12 seconds'`, [room, pid]);
  const r = await c.query(`select pid,name,color,s,extract(epoch from ts)*1000 as t from mp_presence
    where room=$1 and pid<>$2 and ts > now() - interval '12 seconds' order by ts desc limit ${MAX_PLAYERS}`, [room, pid]);
  const map = (row) => ({ pid: row.pid, name: row.name, color: row.color, s: row.s,
    age: Math.max(0, Math.round(Date.now() - Number(row.t))) });
  if (cnt.rows[0].n >= MAX_PLAYERS) return { full: true, players: r.rows.map(map) };
  await c.query(`insert into mp_presence (room,pid,name,color,s,ts) values ($1,$2,$3,$4,$5,now())
    on conflict (room,pid) do update set name=excluded.name,color=excluded.color,s=excluded.s,ts=now()`,
    [room, pid, name, color, JSON.stringify(s)]);
  await c.query(`delete from mp_presence where ts < now() - interval '90 seconds'`);
  return { full: false, players: r.rows.map(map) };
}

function memTick(room, pid, name, color, s) {
  const now = Date.now();
  for (const [k, v] of mem) if (now - v.ts > GC) mem.delete(k);
  const others = [];
  for (const v of mem.values())
    if (v.room === room && v.pid !== pid && now - v.ts <= TTL) others.push(v);
  others.sort((a, b) => b.ts - a.ts);
  const view = others.slice(0, MAX_PLAYERS).map(({ pid, name, color, s, ts }) => ({ pid, name, color, s, age: now - ts }));
  if (others.length >= MAX_PLAYERS) return { full: true, players: view };
  mem.set(room + "|" + pid, { room, pid, name, color, s, ts: now });
  return { full: false, players: view };
}

function readBody(req, limit = 4096) {
  return new Promise((resolve, reject) => {
    let b = "";
    req.on("data", (c) => { b += c; if (b.length > limit) { reject(new Error("too large")); req.destroy(); } });
    req.on("end", () => resolve(b));
    req.on("error", reject);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  if (url.pathname === "/api/mp") {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("content-type", "application/json");
    try {
      if (req.method === "POST") {
        const j = JSON.parse((await readBody(req)) || "{}");
        const room = String(j.room || "plaza").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 24) || "plaza";
        const pid = String(j.pid || "").replace(/[^\x20-\x7e]/g, "").slice(0, 32);
        const name = String(j.name || "").replace(/[^\x20-\x7e]/g, "").slice(0, 20);
        const color = String(j.color || "e85d4a").replace(/[^0-9a-f]/gi, "").slice(0, 8);
        if (!pid) { res.writeHead(400); return res.end(JSON.stringify({ error: "pid required" })); }
        const s = j.s && typeof j.s === "object" ? {
          p: Array.isArray(j.s.p) ? j.s.p.map(Number).slice(0, 3) : [0, 0, 0],
          v: Array.isArray(j.s.v) ? j.s.v.map(Number).slice(0, 3) : [0, 0, 0],
          yaw: Number(j.s.yaw) || 0, run: Number(j.s.run) || 0,
          m: String(j.s.m || "ground").slice(0, 8),
          a: Array.isArray(j.s.a) ? j.s.a.map(Number).slice(0, 3) : null,
        } : {};
        const r = DB_URL
          ? await pgUpsert(room, pid, name, color, s)
          : memTick(room, pid, name, color, s);
        res.writeHead(200);
        return res.end(JSON.stringify({ now: Date.now(), full: r.full, players: r.players }));
      }
      if (req.method === "GET") {
        const room = (url.searchParams.get("room") || "plaza").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 24) || "plaza";
        const players = DB_URL
          ? (await pgUpsert(room, "__read", "", "", {})).players.filter((p) => p.pid !== "__read")
          : [...mem.values()].filter((v) => v.room === room && Date.now() - v.ts <= TTL)
              .sort((a, b) => b.ts - a.ts)
              .slice(0, MAX_PLAYERS).map(({ pid, name, color, s, ts }) => ({ pid, name, color, s, age: Date.now() - ts }));
        res.writeHead(200);
        return res.end(JSON.stringify({ now: Date.now(), players }));
      }
      res.writeHead(405); return res.end(JSON.stringify({ error: "method" }));
    } catch (e) {
      res.writeHead(500); return res.end(JSON.stringify({ error: String(e.message || e) }));
    }
  }
  // static
  let p = normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, "");
  if (p === "/" || p === "\\") p = "/index.html";
  const file = join(ROOT, p);
  try {
    const data = await readFile(file);
    res.writeHead(200, { "content-type": MIME[extname(file)] || "application/octet-stream",
      "cache-control": extname(file) === ".html" ? "no-cache" : "public, max-age=3600" });
    res.end(data);
  } catch {
    res.writeHead(404); res.end("not found");
  }
});

server.listen(PORT, "127.0.0.1", () =>
  console.log(`[mp-local] http://127.0.0.1:${PORT}  store=${process.env.DATABASE_URL ? "postgres" : "memory"}`));
