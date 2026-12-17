// fake_swing_peer.mjs — a synthetic SWINGING room member at real-client cadence.
//
// Simulates the ping-pong transport of a real client: one POST per "RTT",
// each containing a full state packet quantized exactly like the game's
// sampleSelf() (positions .1u, velocities .1u/s, yaw .001rad, tension .01).
// The swing is REAL pendulum kinematics on a fixed anchor, so the receiving
// client's Hermite + pendulum extrapolation has a true arc to reconstruct.
//
// Jitter: post intervals follow the profile measured on production
// (scripts/mp_latency_probe.py: median ~130 ms, p95 ~340 ms) — 15% of posts
// spike 150-450 ms late, 5% spike hard. This reproduces the user's real
// conditions; a mean-only render buffer underflows on spikes and the ghost
// chop-pops. Usage:
//   node fake_swing_peer.mjs <base> <room> <pid> [jitter]
const base = process.argv[2] || "http://127.0.0.1:8801";
const room = process.argv[3] || "chop";
const pid = process.argv[4] || "chop-peer-1";
const jitter = process.argv[5] !== "0";

const ANCHOR = [88, 464, 287];
const ROPE = 3.6;          // rope length (u)
const OMEGA = 1.7;         // pendulum angular frequency (rad/s) — feel of the game's swing
const AMP = 0.85;          // swing amplitude (rad)
const DIR = [1, 0, 0.35];  // swing plane direction (xz), normalized
const G = [0, -1, 0];      // gravity direction (unit)

const dl = Math.hypot(DIR[0], DIR[2]);
const D = [DIR[0] / dl, 0, DIR[2] / dl];

let t0 = Date.now();
let last = 0;

function state(nowMs) {
  const t = (nowMs - t0) / 1000;
  const th = AMP * Math.sin(OMEGA * t);          // swing angle
  const w = AMP * OMEGA * Math.cos(OMEGA * t);   // angular velocity
  // pendulum position: r = L·(cosθ·(-ĝ) + sinθ·d̂),  v = L·w·(sinθ·(-ĝ)... —
  // derivative of r wrt t:  dr/dθ · dθ/dt
  const c = Math.cos(th), s = Math.sin(th);
  const p = [
    ANCHOR[0] + ROPE * (s * D[0]),
    ANCHOR[1] - ROPE * c,
    ANCHOR[2] + ROPE * s * D[2],
  ];
  // dr/dθ = L·(c·d̂ + s·(-ĝ))  → velocity (rad/s × dr/dθ)
  const v = [
    ROPE * w * (c * D[0]),
    ROPE * w * s,
    ROPE * w * (c * D[2]),
  ];
  // face along horizontal velocity
  const yaw = Math.atan2(v[0], v[2]);
  const spd = Math.hypot(v[0], v[1], v[2]);
  // sampleSelf-style quantization
  const q1 = (x) => +x.toFixed(1);
  return {
    p: [q1(p[0]), q1(p[1]), q1(p[2])],
    v: [q1(v[0]), q1(v[1]), q1(v[2])],
    yaw: +yaw.toFixed(3), run: +Math.min(9, spd).toFixed(2),
    m: "swing", a: ANCHOR, h: 1, tn: +Math.max(0, Math.min(1, 0.75 + 0.2 * c)).toFixed(2),
    dv: 0, cl: 24, td: 99,
  };
}

let stats = { posts: 0, errs: 0, lastLat: 0 };
async function post() {
  const body = JSON.stringify({ room, pid, name: "Swinger", color: "ffb547", s: state(Date.now()) });
  const tSend = Date.now();
  try {
    await fetch(base + "/api/mp", { method: "POST", headers: { "content-type": "application/json" }, body });
    stats.posts++;
    stats.lastLat = Date.now() - tSend;
  } catch { stats.errs++; }
}

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

(async () => {
  console.log(`fake SWINGER -> ${base} room=${room} pid=${pid} jitter=${jitter}`);
  const ivs = [];
  while (true) {
    const started = Date.now();
    await post();
    // ping-pong cadence: max(TICK_MS, RTT-ish) + jitter profile
    let iv = 128 + Math.random() * 10;
    if (jitter) {
      const r = Math.random();
      if (r < 0.05) iv += 250 + Math.random() * 280;   // hard spike (p99)
      else if (r < 0.15) iv += 120 + Math.random() * 180; // p95 spike
    }
    ivs.push(Date.now() - started + iv);
    if (ivs.length >= 40) {
      ivs.sort();
      console.error(`[peer] posts=${stats.posts} errs=${stats.errs} lastApi=${stats.lastLat}ms iv med=${ivs[Math.floor(ivs.length / 2)]} p95=${ivs[Math.floor(ivs.length * 0.95)]}`);
      ivs.length = 0;
    }
    await sleep(iv);
  }
})();
