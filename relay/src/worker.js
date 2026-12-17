// mp-relay — Cloudflare Worker + Durable Object WebSocket presence relay.
//
// WHY THIS EXISTS — the latency story:
//   The game's netcode used to tick over HTTP ping-pong: every snapshot cost a
//   full POST -> Vercel serverless -> Neon Postgres -> back round trip, and the
//   client sends strictly ONE request in flight, so the snapshot CADENCE equals
//   the whole round trip (measured: median ~90 ms, p95 ~340 ms). The receiving
//   ghost then sits behind a jitter buffer deep enough (130-460 ms) to hide
//   that variance — end-to-end, the remote player trails their own motion by
//   roughly half a second and every p95 spike kinks the swing.
//
//   This relay replaces the hot path with one persistent WebSocket per client
//   to the nearest Cloudflare edge colo. A Room Durable Object holds the whole
//   roster IN MEMORY and pushes a coalesced snapshot to every member every
//   FLUSH_MS — no TLS handshake, no cold lambda, no SQL in the tick path.
//   Snapshot cadence drops from "one round trip" to ~30 ms, and the client's
//   jitter buffer self-tightens (its target is derived from the observed
//   snapshot interval), so the remote swing both updates faster AND renders
//   closer to "now".
//
// TRANSPORT CONTRACT (mirrors /api/mp field-for-field so the client keeps one
// ingestion code path for both transports):
//   client -> server text frames:
//     {t:"s", s:{p,v,yaw,run,m,a,h,tn,dv,cl,td}, em?, chat?, na?}
//        na — the client's HTTP room-clock age (seconds) observed at handoff;
//             the FIRST state frame seeds the DO's room epoch so a WS room and
//             an HTTP-fallback peer in the same room share ONE ambient world
//             clock (the traffic/npc desync bug must never come back).
//     {t:"p", ts}                     — ping; answered inline, never buffered
//   server -> client text frames:
//     {t:"hello", now, age, full}     — on accept; age seeds the room clock
//     {t:"s", now, age, players[], gone[], full?}
//        players[]: {pid,name,color,s,age}   age = ms since that player's last
//        state frame (client back-dates its buffer stamps with it — same shape
//        as the HTTP roster)
//        gone[]: pids whose socket closed — receivers despawn instantly
//        instead of waiting out MISS_TTL
//        full: present ONLY on a spectator's frames (room at MAX_PLAYERS)
//     {t:"pong", ts}                  — ping echo
//
// DURABILITY — the Hibernation API: sockets are accepted through
// state.acceptWebSocket and per-socket identity rides serializeAttachment, so
// a DO eviction or a runtime deploy never drops a live room: the socket wakes
// the DO on the next frame, the roster rehydrates from storage, and play
// continues. Presence itself is deliberately ephemeral (it was never durable
// over HTTP either): a player not heard from for PRESENCE_TTL is GC'd, so a
// rehydrate can only ever resurrect players that are still actively sending.
//
// ROOM CLOCK — one epoch per room, persisted once. The first state frame that
// carries `na` anchors epoch = now - na*1000; every snapshot thereafter
// reports age = (now - epoch)/1000 and clients re-anchor their ambient-city
// sim to it (engine render-time rewrite lives in the client mod).

const FLUSH_MS = 30;        // snapshot coalesce window — ~33 snapshots/s
const PRESENCE_TTL = 8000;  // ms without a state frame -> GC (a hidden tab still
                            // heartbeats every 2.5 s, so this rides 3 misses)
const MAX_PLAYERS = 12;     // same cap as the HTTP room
const OUTGOING_MS = 6000;   // emote/chat ride the row this long after sending

function clean(v, max) {
  return typeof v === "string" ? v.replace(/[^\x20-\x7e]/g, "").slice(0, max) : "";
}

export class Room {
  constructor(state, env) {
    this.state = state;
    this.ready = false;
    this.players = new Map(); // pid -> {pid,name,color,s,em,chat,ts}
    this.epoch = null;        // room world-clock anchor (ms)
    this.justLeft = new Set(); // pids removed since the last flush -> gone[]
    this.lastBroadcastAt = 0;  // last snapshot broadcast (ms) — coalesce window
    this.lastRosterSave = 0;   // hibernation-seed write throttle (1/s)
    this.pendingCatchup = false; // frames deferred to the catch-up alarm
  }

  async init() {
    if (this.ready) return;
    this.ready = true;
    const saved = await this.state.storage.get(["epoch", "roster"]);
    this.epoch = typeof saved.epoch === "number" ? saved.epoch : null;
    if (saved.roster && Array.isArray(saved.roster.players)) {
      const now = Date.now();
      for (const p of saved.roster.players) {
        // resurrection only for players that could still be alive: their last
        // state frame must be inside the presence window
        if (p && p.pid && typeof p.ts === "number" && now - p.ts < PRESENCE_TTL) {
          this.players.set(p.pid, p);
        }
      }
      if (this.epoch == null && typeof saved.roster.epoch === "number") {
        this.epoch = saved.roster.epoch;
      }
    }
  }

  async scheduleFlush() {
    if ((await this.state.storage.getAlarm()) == null) {
      await this.state.storage.setAlarm(Date.now() + FLUSH_MS);
    }
  }

  // THE LATENCY-CRITICAL PATH. A state frame that lands ≥ FLUSH_MS after the
  // previous broadcast is broadcast IMMEDIATELY — the receiving client sees
  // it after one network leg, with zero scheduling in between. Only frames
  // inside the coalesce window defer to a catch-up alarm, so the broadcast
  // rate stays bounded (~33/s) no matter how many players spam, and the
  // design never depends on alarms firing on a tight schedule (a loaded
  // machine just merges a few windows; it can never stall the stream).
  async maybeBroadcast() {
    if (Date.now() - this.lastBroadcastAt >= FLUSH_MS) {
      await this.flush();
    } else {
      this.pendingCatchup = true; // the deferred frames flush on the alarm
      await this.scheduleFlush();
    }
  }

  async fetch(req) {
    await this.init();
    const url = new URL(req.url);
    if (url.pathname !== "/ws") return new Response("not found", { status: 404 });
    if ((req.headers.get("Upgrade") || "").toLowerCase() !== "websocket") {
      return new Response("expected websocket", { status: 426 });
    }
    const pid = clean(url.searchParams.get("pid"), 32);
    if (!pid) return new Response("pid required", { status: 400 });
    const name = clean(url.searchParams.get("name"), 20) || "ghost";
    const color = (clean(url.searchParams.get("color"), 8).replace(/[^0-9a-f]/gi, "") || "e85d4a").slice(0, 6);

    const pair = new WebSocketPair();
    // spectator if the room is at cap and this pid holds no seat
    const full = !this.players.has(pid) && this.players.size >= MAX_PLAYERS;
    this.state.acceptWebSocket(pair[1], [pid]);
    pair[1].serializeAttachment({ pid, name, color, full });
    pair[1].send(JSON.stringify({
      t: "hello", now: Date.now(),
      age: this.epoch == null ? null : Math.max(0, (Date.now() - this.epoch) / 1000),
      full,
    }));
    if (!full) {
      this.players.set(pid, { pid, name, color, s: null, em: null, chat: null, ts: Date.now() });
      await this.scheduleFlush();
    }
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  async webSocketMessage(ws, msg) {
    await this.init();
    let m;
    try { m = JSON.parse(typeof msg === "string" ? msg : ""); } catch { return; }
    if (!m || typeof m !== "object") return;

    // ping: answer inline, never through the flush — the chip's ms readout
    // must measure the pure link, not wait for a snapshot edge
    if (m.t === "p") {
      try { ws.send(JSON.stringify({ t: "pong", ts: m.ts })); } catch {}
      return;
    }
    if (m.t !== "s") return;
    const att = ws.deserializeAttachment();
    if (!att || att.full) return; // spectators send nothing; they only watch

    const now = Date.now();
    // room-clock seeding: the first frame that carries the client's HTTP age
    // pins the DO epoch so WS and HTTP-fallback peers share one world clock
    if (this.epoch == null) {
      this.epoch = Number.isFinite(m.na) && m.na >= 0 ? now - m.na * 1000 : now;
      await this.state.storage.put("epoch", this.epoch);
    }

    let rec = this.players.get(att.pid);
    if (!rec) {
      if (this.players.size >= MAX_PLAYERS) {
        ws.serializeAttachment({ ...att, full: true });
        try { ws.send(JSON.stringify({ t: "hello", now, age: Math.max(0, (now - this.epoch) / 1000), full: true })); } catch {}
        return;
      }
      rec = { pid: att.pid, name: att.name, color: att.color, s: null, em: null, chat: null, ts: now };
      this.players.set(att.pid, rec);
    }
    rec.ts = now;
    if (m.s && typeof m.s === "object") rec.s = m.s;
    if (m.em && typeof m.em === "object") rec.em = { ...m.em, at: now };
    if (m.chat && typeof m.chat === "object" && clean(m.chat.t, 48)) {
      rec.chat = { t: clean(m.chat.t, 48), q: m.chat.q, at: now };
    }
    await this.maybeBroadcast();
  }

  async alarm() {
    // catch-up path: frames that arrived inside the coalesce window flush here
    await this.flush();
  }

  async flush() {
    await this.init();
    const now = Date.now();
    const sockets = this.state.getWebSockets();
    const gone = [];

    // GC: players whose socket is closed OR who stopped sending
    const live = new Set();
    for (const ws of sockets) {
      const att = ws.deserializeAttachment();
      if (att && att.pid && !att.full) live.add(att.pid);
    }
    for (const [pid, rec] of this.players) {
      if (!live.has(pid) || now - rec.ts > PRESENCE_TTL) {
        this.players.delete(pid);
        gone.push(pid);
      }
    }
    // explicit departures (socket closed) are reported instantly so receivers
    // start the shrink-out now instead of waiting out their MISS_TTL
    if (this.justLeft.size) {
      for (const pid of this.justLeft) if (!gone.includes(pid)) gone.push(pid);
      this.justLeft.clear();
    }

    if (sockets.length) {
      const age = this.epoch == null ? null : Math.max(0, (now - this.epoch) / 1000);
      const roster = [...this.players.values()].map((p) => ({
        pid: p.pid, name: p.name, color: p.color,
        // em/chat ride the state object exactly like the HTTP row does
        s: p.s && typeof p.s === "object"
          ? {
              ...p.s,
              ...(p.em && now - p.em.at < OUTGOING_MS ? { em: { i: p.em.i, q: p.em.q } } : {}),
              ...(p.chat && now - p.chat.at < OUTGOING_MS ? { chat: { t: p.chat.t, q: p.chat.q } } : {}),
            }
          : null,
        age: Math.max(0, Math.min(1000, now - p.ts)),
      }));
      const base = { t: "s", now, age, players: roster, gone };
      const fullPayload = JSON.stringify({ ...base, full: true });
      const payload = JSON.stringify(base);
      for (const ws of sockets) {
        const att = ws.deserializeAttachment();
        try { ws.send(att && att.full ? fullPayload : payload); } catch {}
      }
      this.lastBroadcastAt = now;
      // hibernation rehydration seed — written at most 1/s (a wake reads this
      // back and GCs anything past the TTL; sub-second staleness is invisible
      // because live players re-announce within 50 ms anyway)
      if (now - this.lastRosterSave > 1000) {
        this.lastRosterSave = now;
        await this.state.storage.put("roster", {
          epoch: this.epoch,
          players: [...this.players.values()].map((p) => ({
            pid: p.pid, name: p.name, color: p.color, s: p.s,
            em: null, chat: null, ts: p.ts,
          })),
        });
      }
    } else {
      // empty room: one last write so the epoch outlives the DO
      await this.state.storage.put("roster", { epoch: this.epoch, players: [] });
    }
    // when a flush was triggered by the catch-up alarm the loop must continue
    // only if frames kept arriving inside the window — scheduleFlush() marks
    // that; a plain immediate flush needs no reschedule (the next incoming
    // frame broadcasts itself)
    if (this.pendingCatchup) {
      this.pendingCatchup = false;
      if (this.state.getWebSockets().length) await this.scheduleFlush();
    }
  }

  async webSocketClose(ws) {
    const att = ws.deserializeAttachment();
    if (att && att.pid && this.players.delete(att.pid)) {
      this.justLeft.add(att.pid);
      await this.flush(); // everyone else sees the leave immediately
    }
  }

  async webSocketError(ws) {
    return this.webSocketClose(ws);
  }
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname === "/ws") {
      const room = (url.searchParams.get("room") || "plaza").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 24) || "plaza";
      // one DO per room: idFromName maps the room id to a stable singleton,
      // so every member of a room lands on the same in-memory roster
      const stub = env.ROOMS.get(env.ROOMS.idFromName(room));
      return stub.fetch(req);
    }
    if (url.pathname === "/health") {
      return new Response(JSON.stringify({ ok: true, now: Date.now() }), {
        headers: { "content-type": "application/json", "cache-control": "no-store" },
      });
    }
    return new Response("mp-relay — ghost city edge presence\n", {
      headers: { "content-type": "text/plain" },
    });
  },
};
