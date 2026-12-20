// Offline sanity test for the new streamRope math (width scaling + collapse guard).
const ROPE_SEGS = 10;

function buildRibbon(wp, anL, cam, tension) {
  const dxa = anL.x - wp.x, dya = anL.y - wp.y, dza = anL.z - wp.z;
  const dist = Math.hypot(dxa, dya, dza) || 0.001;
  const sag = (1 - Math.min(1, tension || 1)) * 0.11 * dist;
  const mx = (wp.x + anL.x) / 2, mz = (wp.z + anL.z) / 2;
  const my = (wp.y + anL.y) / 2 - sag;
  const out = [];
  const hw0 = 0.11, hw1 = 0.06;
  for (let i = 0; i <= ROPE_SEGS; i++) {
    const t = i / ROPE_SEGS, it = 1 - t;
    const px = it * it * wp.x + 2 * it * t * mx + t * t * anL.x;
    const py = it * it * wp.y + 2 * it * t * my + t * t * anL.y;
    const pz = it * it * wp.z + 2 * it * t * mz + t * t * anL.z;
    const tx = 2 * it * (mx - wp.x) + 2 * t * (anL.x - mx);
    const ty = 2 * it * (my - wp.y) + 2 * t * (anL.y - my);
    const tz = 2 * it * (mz - wp.z) + 2 * t * (anL.z - mz);
    const vx = px - cam.x, vy = py - cam.y, vz = pz - cam.z;
    let sx = ty * vz - tz * vy, sy = tz * vx - tx * vz, sz = tx * vy - ty * vx;
    let sl = Math.hypot(sx, sy, sz);
    const tl = Math.hypot(tx, ty, tz) || 1;
    let fellBack = false;
    if (sl < 0.12 * tl) {
      let axr = 0, ayr = 1, azr = 0;
      if (Math.abs(ty) > 0.85 * tl) { ayr = 0; azr = 1; }
      sx = ty * azr - tz * ayr; sy = tz * axr - tx * azr; sz = tx * ayr - ty * axr;
      sl = Math.hypot(sx, sy, sz) || 1;
      fellBack = true;
    }
    const viewD = Math.hypot(vx, vy, vz) || 0.001;
    const wS = Math.min(4.5, Math.max(1, viewD / 26));
    const hw = (hw0 + (hw1 - hw0) * t) * wS;
    sx = sx / sl * hw; sy = sy / sl * hw; sz = sz / sl * hw;
    out.push({ i, t, viewD: +viewD.toFixed(1), hw: +hw.toFixed(3), fallback: fellBack,
      perp: +(sx * vx + sy * vy + sz * vz / (Math.hypot(sx, sy, sz) * viewD || 1)).toFixed(2) });
  }
  return out;
}

// Case 1: normal view, 30u away — width scales slightly (wS ~1.15)
const wp = { x: 0, y: 1.5, z: 0 }, anL = { x: -3, y: 13, z: -1 };
const cam = { x: 8, y: 6, z: 28 };
const r1 = buildRibbon(wp, anL, cam, 1);
console.log("case1 (30u view):");
r1.filter(p => p.i % 5 === 0).forEach(p => console.log(" ", JSON.stringify(p)));

// Case 2: far spectating view, 120u away — wS capped 4.5 → hw ~0.5u
const cam2 = { x: 40, y: 60, z: 100 };
const r2 = buildRibbon(wp, anL, cam2, 1);
console.log("case2 (120u view):");
r2.filter(p => p.i % 5 === 0).forEach(p => console.log(" ", JSON.stringify(p)));

// Case 3: looking straight DOWN the rope (camera below wrist, rope nearly vertical)
const cam3 = { x: 0.4, y: -8, z: 0.1 };
const r3 = buildRibbon({ x: 0, y: 1.5, z: 0 }, { x: -0.1, y: 13, z: -0.2 }, cam3, 1);
console.log("case3 (along-rope view):");
r3.forEach(p => console.log(" ", JSON.stringify(p)));
