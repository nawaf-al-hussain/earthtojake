// Local test server for the multiplayer mod.
// Serves prototype/public statically and implements /api/mp IN MEMORY with the
// same response semantics as the shipped handler (presence TTL, room cap 12,
// monotonic per-room world-clock epoch in `age`, row age in `age` of each row)
// so probes run hermetically. A TEST-ONLY hook (env SWING_PID) rewrites that
// pid's presence row into a mid-swing state. The real Neon handler is exercised
// on deploy; this clone exists so client behavior is testable offline.
import http from "http";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUB = path.join(__dirname, "..", "prototype", "public");
const PORT = Number(process.env.PORT || 8788);
const SWING_PID = process.env.SWING_PID || "";
const SWING_MODE = process.env.SWING_MODE || "swing"; // 'ground' disables the hook
const SWING_ANCHOR = process.env.SWING_ANCHOR
  ? process.env.SWING_ANCHOR.split(",").map(Number)
  : [0, 0, 0];
const PRESENCE_TTL = 12000;
const MAX_PLAYERS = 12;

const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json",
  ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp",
  ".bin": "application/octet-stream", ".glb": "model/gltf-binary",
  ".woff2": "font/woff2", ".svg": "image/svg+xml", ".ico": "image/x-icon",
};

// room -> { t0, players: Map(pid -> {name,color,s,ts}) }
const rooms = new Map();

function gcRoom(r) {
  const now = Date.now();
  for (const [pid, row] of r.players) if (now - row.ts > PRESENCE_TTL) r.players.delete(pid);
}

function apiPost(req, res, body) {
  let j;
  try { j = JSON.parse(body || "{}"); } catch { res.writeHead(400); return res.end("{}"); }
  const room = String(j.room || "plaza").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 24) || "plaza";
  const pid = String(j.pid || "").slice(0, 32);
  if (!pid) { res.writeHead(400); return res.end("{}"); }
  let r = rooms.get(room);
  if (!r) { r = { t0: Date.now(), players: new Map() }; rooms.set(room, r); }
  gcRoom(r);
  const s = (j.s && typeof j.s === "object") ? j.s : {};
  if (SWING_PID && pid === SWING_PID && SWING_MODE !== "ground") {
    s.m = "swing";
    s.a = SWING_ANCHOR;
    s.h = 1;
    s.tn = 0.94;
  }
  r.players.set(pid, {
    name: String(j.name || "").slice(0, 20),
    color: String(j.color || "e85d4a").replace(/[^0-9a-f]/gi, "").slice(0, 8) || "e85d4a",
    s, ts: Date.now(),
  });
  const others = [...r.players.entries()]
    .filter(([p]) => p !== pid)
    .sort((a, b) => b[1].ts - a[1].ts)
    .slice(0, MAX_PLAYERS)
    .map(([p, row]) => ({ pid: p, name: row.name, color: row.color, s: row.s, age: Math.max(0, Date.now() - row.ts) }));
  res.writeHead(200, { "content-type": "application/json" });
  res.end(JSON.stringify({ now: Date.now(), age: Math.round((Date.now() - r.t0) / 100) / 10, players: others }));
}

function apiGet(req, res, url) {
  const room = url.searchParams.get("room") || "plaza";
  const r = rooms.get(room);
  gcRoom(r || { players: new Map() });
  const players = r ? [...r.players.entries()]
    .sort((a, b) => b[1].ts - a[1].ts).slice(0, MAX_PLAYERS)
    .map(([p, row]) => ({ pid: p, name: row.name, color: row.color, s: row.s, age: Math.max(0, Date.now() - row.ts) })) : [];
  res.writeHead(200, { "content-type": "application/json" });
  res.end(JSON.stringify({ now: Date.now(), age: r ? Math.round((Date.now() - r.t0) / 100) / 10 : null, players }));
}

function serve(req, res) {
  let p = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (p === "/") p = "/index.html";
  const f = path.join(PUB, p);
  if (!f.startsWith(PUB)) { res.writeHead(403); return res.end(); }
  fs.readFile(f, (err, data) => {
    if (err) { res.writeHead(404); return res.end("nope"); }
    res.writeHead(200, { "content-type": MIME[path.extname(f)] || "application/octet-stream" });
    res.end(data);
  });
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  if (url.pathname === "/api/mp") {
    if (req.method === "POST") {
      const chunks = [];
      req.on("data", (c) => chunks.push(c));
      req.on("end", () => apiPost(req, res, Buffer.concat(chunks).toString("utf8")));
      return;
    }
    if (req.method === "GET") return apiGet(req, res, url);
    res.writeHead(405); return res.end("{}");
  }
  serve(req, res);
});
server.listen(PORT, () => console.log(`[local] public+memory-api on :${PORT} swing_pid=${SWING_PID || "-"}`));
