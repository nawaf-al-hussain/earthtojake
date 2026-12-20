// mp_ws_relay_probe — two-client latency probe for the mp-relay edge transport.
//
// Spawns two WebSocket clients in one room, exactly like two game tabs:
//   • both send their state at the client's WS cadence (TICK_WS_MS = 50 ms)
//     using the real snapshot schema {p,v,yaw,run,m,a,h,tn,dv,cl,td}
//   • B stamps every state with a sequence number + send wall-clock; A measures
//     Date.now() - stamp when B's state first arrives -> true cross-client
//     delivery latency (server flush window + both network legs included)
//   • A measures snapshot arrival cadence (mean/p50/p95) and ping RTT
//   • on shutdown B closes its socket; A must see B leave within a flush
//
// Usage: node scripts/mp_ws_relay_probe.mjs [wsUrl] [room] [seconds]
//   wsUrl default: wss://mp-relay.ghostcity-mp.workers.dev/ws
//   local:    node scripts/mp_ws_relay_probe.mjs ws://127.0.0.1:8787/ws

const WS_URL = process.argv[2] || "wss://mp-relay.ghostcity-mp.workers.dev/ws";
const ROOM = process.argv[3] || "probe-" + Math.random().toString(36).slice(2, 8);
const SECONDS = Number(process.argv[4] || 8);

const TICK = 50; // matches the client's TICK_WS_MS

function url(pid, name) {
  return `${WS_URL}?room=${encodeURIComponent(ROOM)}&pid=${pid}&name=${encodeURIComponent(name)}&color=6fd08c`;
}

const swingPath = (t) => ({
  p: [+Math.sin(t).toFixed(1), +(60 + 14 * Math.sin(t * 0.7)).toFixed(1), +(80 + 12 * Math.cos(t * 0.7)).toFixed(1)],
  v: [+(14 * Math.cos(t)).toFixed(1), 0, +(-12 * Math.sin(t * 0.7)).toFixed(1)],
  yaw: +(Math.sin(t) * 3).toFixed(3), run: 1,
  m: "swing", a: [0, 90, 60], h: 1, tn: 0.85, dv: 0, cl: 8, td: 99,
});

function client(pid, name) {
  const ws = new WebSocket(url(pid, name));
  const c = { pid, name, ws, snaps: 0, intervals: [], xlat: [], rtts: [], lastSeq: 0, lastRecv: 0, lastPos: null, sawGone: null, hello: null, errs: [] };
  ws.onopen = () => {
    c.openAt = Date.now();
    c.sendTimer = setInterval(() => {
      if (ws.readyState !== 1) return;
      c.seq = (c.seq || 0) + 1;
      const s = swingPath((Date.now() - c.openAt) / 1000);
      s.sq = c.seq; s.st = Date.now();
      ws.send(JSON.stringify({ t: "s", s }));
      if (Date.now() - (c.lastPingAt || 0) > 500) {
        c.lastPingAt = Date.now();
        ws.send(JSON.stringify({ t: "p", ts: c.lastPingAt }));
      }
    }, TICK);
  };
  ws.onmessage = (ev) => {
    let m; try { m = JSON.parse(ev.data); } catch { return; }
    const now = Date.now();
    if (m.t === "hello") { c.hello = m; return; }
    if (m.t === "pong") { c.rtts.push(now - m.ts); return; }
    if (m.t !== "s") return;
    c.snaps++;
    if (c.lastRecv) {
      const iv = now - c.lastRecv;
      if (iv > 5 && iv < 2000) c.intervals.push(iv);
    }
    c.lastRecv = now;
    const other = (m.players || []).find((p) => p.pid !== pid);
    if (other && other.s && Number.isFinite(other.s.sq) && other.s.sq > c.lastSeq) {
      c.lastSeq = other.s.sq;
      if (Number.isFinite(other.s.st)) c.xlat.push(now - other.s.st);
    }
    if (Array.isArray(m.gone) && m.gone.length) c.sawGone = now;
    if (m.full) c.fullSeen = true;
  };
  ws.onerror = () => c.errs.push("error");
  ws.onclose = () => { clearInterval(c.sendTimer); c.closedAt = Date.now(); };
  return c;
}

const pct = (arr, p) => {
  if (!arr.length) return NaN;
  const a = [...arr].sort((x, y) => x - y);
  return a[Math.min(a.length - 1, Math.floor((p / 100) * a.length))];
};
const mean = (arr) => (arr.length ? arr.reduce((s, x) => s + x, 0) / arr.length : NaN);
const r1 = (x) => Number.isFinite(x) ? Math.round(x * 10) / 10 : x;

const A = client("probe-a", "Alpha");
const B = client("probe-b", "Bravo");

await new Promise((res) => setTimeout(res, SECONDS * 1000));

// leave test: B closes, A should get a gone[] / empty roster quickly
const bCloseAt = Date.now();
try { B.ws.close(); } catch {}
await new Promise((res) => setTimeout(res, 1500));
try { A.ws.close(); } catch {}

const report = {
  url: WS_URL, room: ROOM, seconds: SECONDS,
  hello: { a: A.hello, b: B.hello },
  a: {
    snaps: A.snaps,
    cadenceMs: { mean: r1(mean(A.intervals)), p50: r1(pct(A.intervals, 50)), p95: r1(pct(A.intervals, 95)), p99: r1(pct(A.intervals, 99)) },
    crossClientLatencyMs: { mean: r1(mean(A.xlat)), p50: r1(pct(A.xlat, 50)), p95: r1(pct(A.xlat, 95)), max: r1(Math.max(...A.xlat, 0)) },
    pingRttMs: { mean: r1(mean(A.rtts)), p50: r1(pct(A.rtts, 50)), p95: r1(pct(A.rtts, 95)) },
    leaveSeenMs: A.sawGone ? A.sawGone - bCloseAt : null,
    errs: A.errs,
  },
  b: {
    snaps: B.snaps,
    cadenceMs: { mean: r1(mean(B.intervals)), p50: r1(pct(B.intervals, 50)), p95: r1(pct(B.intervals, 95)) },
    pingRttMs: { mean: r1(mean(B.rtts)), p50: r1(pct(B.rtts, 50)) },
    errs: B.errs,
  },
};
console.log(JSON.stringify(report, null, 2));

// exit code 1 when any gate fails — CI/harness friendly
const gates = [
  ["A hello received", !!A.hello],
  ["B hello received", !!B.hello],
  ["A saw snapshots", A.snaps > 50],
  ["A cadence p95 < 120ms", pct(A.intervals, 95) < 120],
  ["A cross-client p95 < 180ms", pct(A.xlat, 95) < 180],
  ["A ping RTT p95 < 120ms", pct(A.rtts, 95) < 120],
  ["A saw B leave fast", report.a.leaveSeenMs != null && report.a.leaveSeenMs < 500],
];
let ok = true;
for (const [name, pass] of gates) {
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}`);
  if (!pass) ok = false;
}
process.exit(ok ? 0 : 1);
