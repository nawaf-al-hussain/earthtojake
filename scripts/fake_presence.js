// fake_presence.js — synthetic room member for diagnostics.
// POSTs a static presence row every 500ms so a real page sees one "Probe"
// ghost (real actor, full pipeline) without booting a second browser.
const base = process.argv[2] || "http://127.0.0.1:8801";
const room = process.argv[3] || "diag";
const pid = process.argv[4] || "diag-probe-1";
let t = 0;
async function tick() {
  try {
    // gentle walk in place: small loop so poses have real run speed phases
    const wob = Math.sin(t * 0.6) * 1.2;
    await fetch(base + "/api/mp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        room, pid, name: "Probe", color: "6fd08c",
        s: {
          p: [96.8 + wob * 0.2, 460.3, 294.5 + wob],
          v: [0, 0, Math.cos(t * 0.6) * 0.7],
          yaw: 3.14 + Math.sin(t * 0.3) * 0.5,
          run: Math.abs(Math.cos(t * 0.6)) * 6,
          m: "ground", a: null, h: 0, tn: 0, dv: 0, cl: 20, td: 99,
        },
      }),
    });
  } catch {}
  t += 0.5;
}
setInterval(tick, 500);
tick();
console.log("fake presence posting to", base, "room", room, "pid", pid);
