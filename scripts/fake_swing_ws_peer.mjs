// fake_swing_ws_peer — a headless multiplayer peer for the EDGE e2e harness.
//
// Connects to the mp-relay WebSocket (local wrangler dev or the deployed
// relay) and rides the exact client contract: {t:"s", s:{...}} state frames
// at the client's TICK_WS_MS cadence with the REAL snapshot schema. The state
// is a genuine pendulum swing around a fixed anchor — position, velocity and
// yaw all derive analytically from theta(t), so the ghost on the receiving
// client exercises interpolation AND the swing channel (anchor/hand/tension)
// exactly like a real swinging player.
//
// Usage: node scripts/fake_swing_ws_peer.mjs <wsUrl> <room> <pid> [seconds]

const WS_URL = process.argv[2] || "ws://127.0.0.1:8787/ws";
const ROOM = process.argv[3] || "edge-test";
const PID = process.argv[4] || "swing-peer";
const SECONDS = Number(process.argv[5] || 600);

const ANCHOR = [88, 464, 287];   // same anchor as the HTTP harness peer
const ROPE = 14;                  // rope length (units)
const W = 1.9;                    // pendulum angular frequency (rad/s)

const url = `${WS_URL}?room=${encodeURIComponent(ROOM)}&pid=${encodeURIComponent(PID)}&name=Swinger&color=5aa2e8`;
const ws = new WebSocket(url);
let openAt = 0, sent = 0;

ws.onopen = () => { openAt = Date.now(); console.log("[fake-ws-peer] open", url); };
ws.onmessage = (ev) => {
  let m; try { m = JSON.parse(ev.data); } catch { return; }
  if (m.t === "hello") console.log("[fake-ws-peer] hello age=", m.age, "full=", m.full);
};
ws.onclose = () => console.log("[fake-ws-peer] closed");
ws.onerror = () => console.log("[fake-ws-peer] error");

const timer = setInterval(() => {
  if (!openAt || ws.readyState !== 1) return;
  const t = (Date.now() - openAt) / 1000;
  // pendulum: theta swings around PI/2 (bottom of the arc)
  const th = Math.PI / 2 + 0.85 * Math.cos(W * t);
  const dth = -0.85 * W * Math.sin(W * t);
  const x = ANCHOR[0] + ROPE * Math.cos(th);
  const y = ANCHOR[1] - ROPE * Math.sin(th);
  const z = ANCHOR[2] + 2.5 * Math.sin(W * t * 0.5);
  const vx = -ROPE * dth * Math.sin(th);
  const vy = -ROPE * dth * Math.cos(th);
  const vz = 2.5 * W * 0.5 * Math.cos(W * t * 0.5);
  // facing: tangent of the arc, wrapped
  const yaw = Math.atan2(vx, vz);
  const s = {
    p: [+x.toFixed(1), +y.toFixed(1), +z.toFixed(1)],
    v: [+vx.toFixed(1), +vy.toFixed(1), +vz.toFixed(1)],
    yaw: +(Math.sin(yaw) * 3).toFixed(3), run: 0,
    m: "swing", a: ANCHOR, h: 1,
    tn: +(0.82 + 0.12 * Math.sin(W * t)).toFixed(2),
    dv: 0, cl: 20, td: 99,
  };
  // NOTE: no `na` — the room-clock seed rides the REAL client's first frame
  // (it observed the HTTP age at handoff); a bare harness peer must not poison it
  ws.send(JSON.stringify({ t: "s", s }));
  sent++;
}, 50);

setTimeout(() => { clearInterval(timer); try { ws.close(); } catch {} process.exit(0); }, SECONDS * 1000);
process.on("SIGTERM", () => { clearInterval(timer); try { ws.close(); } catch {} process.exit(0); });
