// Replay test — measures the ghost's swing reconstruction chop OFFLINE at a
// real 60 Hz frame rate, renderer-independent (the chop lives in the
// interpolation math, not in the WebGL renderer, which headless swiftshader
// cannot exercise at real frame rates).
//
// Feeds the SAME synthetic snapshot stream (pendulum kinematics quantized like
// sampleSelf(), arrival jitter from the measured production profile: median
// ~130 ms, p95 ~340 ms) through TWO render paths mirrored from
// prototype/public/mods/mp.js:
//   OLD (before this pass): rt = now − RENDER_DELAY, RENDER_DELAY = EMA
//        jump-updated per snapshot (mean-only buffer, clamp 110–320)
//   NEW: slewed RENDER_DELAY + rtClock warp (jitter-aware buffer, clamp 130–460)
// Reports per-frame step / jerk / arc metrics + extrapolation share for both.
const TAU = Math.PI * 2;
const TICK_MS = 120, RENDER_FACTOR = 1.6;
const OLD_CLAMP = [110, 320], NEW_CLAMP = [130, 460];
const JITTER_K = 1.9, DELAY_MIN = 130, DELAY_MAX = 460;
const SLEW_GROW = 110, SLEW_SHRINK = 45, RT_WARP = 0.16;
const SNAP_DIST = 6, EX_TAU = 0.7;
const ZV = [0, 0, 0];

// ---- synthetic swing (same as scripts/fake_swing_peer.mjs) ----
const ANCHOR = [88, 464, 287];
const ROPE = 3.6, OMEGA = 1.7, AMP = 0.85;
const D = [1 / Math.sqrt(1 + 0.1225), 0, 0.35 / Math.sqrt(1 + 0.1225)];

function stateTrue(t) {
  const th = AMP * Math.sin(OMEGA * t);
  const w = AMP * OMEGA * Math.cos(OMEGA * t);
  const c = Math.cos(th), s = Math.sin(th);
  const p = [ANCHOR[0] + ROPE * s * D[0], ANCHOR[1] - ROPE * c, ANCHOR[2] + ROPE * s * D[2]];
  const v = [ROPE * w * c * D[0], ROPE * w * s, ROPE * w * c * D[2]];
  const q1 = (x) => +x.toFixed(1);
  return {
    p: [q1(p[0]), q1(p[1]), q1(p[2])],
    v: [q1(v[0]), q1(v[1]), q1(v[2])],
    yaw: +Math.atan2(v[0], v[2]).toFixed(3),
    run: +Math.min(9, Math.hypot(...v)).toFixed(2),
    m: "swing", a: ANCHOR, h: 1,
    tn: +Math.max(0, Math.min(1, 0.75 + 0.2 * c)).toFixed(2),
    dv: 0, cl: 24, td: 99,
  };
}

// snapshot stream: sender posts every ~128ms (+ production jitter profile),
// arrival = send + variable latency (spikes correlate with slow requests)
function makeStream(durS, jitter) {
  const snaps = [];
  let tPost = 0;
  while (tPost < durS) {
    let iv = 128 + Math.random() * 10;
    let net = 25 + Math.random() * 30;
    if (jitter) {
      const r = Math.random();
      if (r < 0.05) { iv += 250 + Math.random() * 280; net += 200 + Math.random() * 300; }
      else if (r < 0.15) { iv += 120 + Math.random() * 180; net += 100 + Math.random() * 150; }
    }
    tPost += iv / 1000;
    snaps.push({ t: tPost, s: stateTrue(tPost), recv: tPost + net / 1000 });
  }
  return snaps;
}

// ---- interpolation core (mirrors mp.js frame() ghost loop) ----
function interp(buf, rt, exTcapMs) {
  let a = buf[0], b = buf[buf.length - 1];
  for (let i = 0; i < buf.length - 1; i++)
    if (buf[i].t <= rt && buf[i + 1].t >= rt) { a = buf[i]; b = buf[i + 1]; break; }
  const jump = Math.hypot(b.p[0]-a.p[0], b.p[1]-a.p[1], b.p[2]-a.p[2]);
  if (jump > SNAP_DIST) a = b;
  const span = Math.max(1, b.t - a.t);
  const alpha = Math.max(0, Math.min(1, (rt - a.t) / span));
  const ex = Math.max(0, rt - b.t);
  const exT = Math.min(ex, exTcapMs) / 1000;
  const exs = exT < EX_TAU ? exT - (exT * exT) / (2 * EX_TAU) : EX_TAU / 2;
  const spanS = span / 1000;
  const u2 = alpha * alpha, u3 = u2 * alpha;
  const h00 = 2*u3 - 3*u2 + 1, h10 = u3 - 2*u2 + alpha, h01 = 3*u2 - 2*u3, h11 = u3 - u2;
  const av = a.v || ZV, bv = b.v || ZV;
  let hx = h00*a.p[0] + h10*spanS*av[0] + h01*b.p[0] + h11*spanS*bv[0];
  let hy = h00*a.p[1] + h10*spanS*av[1] + h01*b.p[1] + h11*spanS*bv[1];
  let hz = h00*a.p[2] + h10*spanS*av[2] + h01*b.p[2] + h11*spanS*bv[2];
  const dev = Math.abs(hx - (a.p[0]+(b.p[0]-a.p[0])*alpha))
            + Math.abs(hy - (a.p[1]+(b.p[1]-a.p[1])*alpha))
            + Math.abs(hz - (a.p[2]+(b.p[2]-a.p[2])*alpha));
  if (dev > Math.max(0.8, 0.3*jump)) {
    hx = a.p[0]+(b.p[0]-a.p[0])*alpha; hy = a.p[1]+(b.p[1]-a.p[1])*alpha; hz = a.p[2]+(b.p[2]-a.p[2])*alpha;
  }
  let px = hx + bv[0]*exs, py = hy + bv[1]*exs, pz = hz + bv[2]*exs;
  if (ex > 0 && b.m === "swing" && Array.isArray(b.a)) {
    const axr = b.a[0], ayr = b.a[1], azr = b.a[2];
    const rx = hx-axr, ry = hy-ayr, rz = hz-azr;
    const rl = Math.hypot(rx, ry, rz);
    const vl = Math.hypot(bv[0], bv[1], bv[2]);
    if (rl > 1.2 && vl > 0.01) {
      const rd = (bv[0]*rx + bv[1]*ry + bv[2]*rz) / (rl*rl);
      const tx = bv[0]-rd*rx, ty = bv[1]-rd*ry, tz = bv[2]-rd*rz;
      const tln = Math.hypot(tx, ty, tz);
      if (tln > 0.01) {
        const nx = (ry*tz - rz*ty)/(rl*tln), ny = (rz*tx - rx*tz)/(rl*tln), nz = (rx*ty - ry*tx)/(rl*tln);
        const ang = (tln/rl)*exs;
        const ca = Math.cos(ang), sa2 = Math.sin(ang);
        const dn = nx*rx + ny*ry + nz*rz;
        px = axr + rx*ca + (ny*rz - nz*ry)*sa2 + nx*dn*(1-ca);
        py = ayr + ry*ca + (nz*rx - nx*rz)*sa2 + ny*dn*(1-ca);
        pz = azr + rz*ca + (nx*ry - ny*rx)*sa2 + nz*dn*(1-ca);
      }
    }
  }
  return { p: [px, py, pz], ex };
}

function replay(snaps, variant, fps = 60, durS = 12) {
  // per-snapshot buffer update (netTick receive side)
  let RENDER_DELAY = 200, delayTarget = 200, lastRecv = 0;
  let ivEma = TICK_MS, ivDev = 25;
  const byPid = []; // single ghost: buf of {t,p,v,m,a,...}
  const arrivals = [...snaps].sort((x, y) => x.recv - y.recv);
  for (const sn of arrivals) {
    if (variant === "old") {
      if (lastRecv) {
        const iv = (sn.recv - lastRecv) * 1000;
        if (iv > 30 && iv < 2500) {
          const ema = RENDER_DELAY / RENDER_FACTOR;
          RENDER_DELAY = Math.max(OLD_CLAMP[0], Math.min(OLD_CLAMP[1], RENDER_FACTOR * (ema * 0.7 + iv * 0.3)));
        }
      }
      lastRecv = sn.recv;
    } else {
      if (lastRecv) {
        const iv = (sn.recv - lastRecv) * 1000;
        if (iv > 30 && iv < 2500) {
          const d = iv - ivEma;
          ivEma += d * 0.25;
          ivDev = ivDev * 0.8 + Math.abs(d) * 0.2;
          delayTarget = Math.max(DELAY_MIN, Math.min(DELAY_MAX, RENDER_FACTOR * ivEma + JITTER_K * ivDev));
        }
      }
      lastRecv = sn.recv;
    }
    const prev = byPid[byPid.length - 1];
    const st = { t: sn.t, p: sn.s.p, v: sn.s.v, m: sn.s.m, a: sn.s.a, tn: sn.s.tn };
    if (prev && st.t <= prev.t) st.t = prev.t + 0.001;
    byPid.push(st);
    if (byPid.length > 10) byPid.shift();
  }
  // frame loop (60 Hz): render clock + damper  (RENDER_DELAY in ms, now/rt in s)
  let rtClock = null, gp = null, extrap = 0, frames = 0;
  const out = [];
  const dt = 1 / fps;
  for (let f = 0; f < durS * fps; f++) {
    const now = f * dt;
    if (variant === "new") {
      const td2 = delayTarget - RENDER_DELAY;
      const slew = (td2 > 0 ? SLEW_GROW : SLEW_SHRINK) * dt;
      RENDER_DELAY += Math.max(-slew, Math.min(slew, td2));
      const rtT = now - RENDER_DELAY / 1000;
      if (rtClock == null || Math.abs(rtT - rtClock) > 0.4) rtClock = rtT;
      else rtClock += dt * (1 + Math.max(-RT_WARP, Math.min(RT_WARP, (rtT - rtClock) / 0.5)));
    }
    const rt = variant === "old" ? now - RENDER_DELAY / 1000 : rtClock;
    const buf = byPid.filter((s) => s.recvTime === undefined); // all pushed
    if (!buf.length) continue;
    // rt must not run ahead of what has arrived
    const arrived = arrivals.filter((sn) => sn.recv <= now);
    if (!arrived.length) continue;
    const bufLocal = [];
    for (const sn of arrived) {
      const st2 = bufLocal[bufLocal.length - 1];
      const s3 = { t: sn.t, p: sn.s.p, v: sn.s.v, m: sn.s.m, a: sn.s.a };
      if (st2 && s3.t <= st2.t) s3.t = st2.t + 0.001;
      bufLocal.push(s3);
    }
    while (bufLocal.length > 10) bufLocal.shift();
    const capMs = variant === "old" ? Math.max(150, RENDER_DELAY) : Math.max(150, RENDER_DELAY * 1.3);
    const r = interp(bufLocal, rt, capMs);
    let p = r.p;
    // output damper (mirrors the group.position easing)
    if (gp == null) gp = [...p];
    const dj = Math.hypot(p[0]-gp[0], p[1]-gp[1], p[2]-gp[2]);
    if (dj > 4) gp = [...p];
    else {
      const kd = 1 - Math.exp(-dt * Math.min(42, 21 / Math.max(dj, 1e-4)));
      gp = [gp[0] + (p[0]-gp[0])*kd, gp[1] + (p[1]-gp[1])*kd, gp[2] + (p[2]-gp[2])*kd];
    }
    if (r.ex > 0) extrap++;
    frames++;
    out.push([...gp]);
  }
  // metrics — chop-specific: the swing's own kinematics make raw step/jerk
  // distributions meaningless (speed varies sinusoidally by design). The
  // CHOP signature is ACCELERATION ROUGHNESS: spikes of stall→snap-back are
  // huge per-frame velocity reversals. Compare each variant's acceleration
  // p95 against the TRUE pendulum path's floor.
  const vel = [];
  for (let i = 1; i < out.length; i++)
    vel.push([(out[i][0]-out[i-1][0])/dt, (out[i][1]-out[i-1][1])/dt, (out[i][2]-out[i-1][2])/dt]);
  const acc = [];
  for (let i = 1; i < vel.length; i++)
    acc.push(Math.hypot(vel[i][0]-vel[i-1][0], vel[i][1]-vel[i-1][1], vel[i][2]-vel[i-1][2]));
  const arc = out.map((p) => Math.abs(Math.hypot(p[0]-ANCHOR[0], p[1]-ANCHOR[1], p[2]-ANCHOR[2]) - ROPE));
  // fidelity: deviation from the true pendulum at the same wall-clock moment
  // (the render delay is BY DESIGN; deviation beyond it is netcode error)
  const dev = [];
  for (let i = 0; i < out.length; i++) {
    const tr = stateTrue(i * dt);
    dev.push(Math.hypot(out[i][0]-tr.p[0], out[i][1]-tr.p[1], out[i][2]-tr.p[2]));
  }
  const a95 = [...acc].sort((a,b)=>a-b)[Math.floor(acc.length*0.95)];
  const d95 = [...dev].sort((a,b)=>a-b)[Math.floor(dev.length*0.95)];
  const arcMax = Math.max(...arc), arcMed = [...arc].sort((a,b)=>a-b)[Math.floor(arc.length/2)];
  return {
    frames, accP95: +a95.toFixed(3),
    devP95: +d95.toFixed(3),
    arcErrMed: +arcMed.toFixed(3), arcErrMax: +arcMax.toFixed(3),
    extrapShare: +(extrap/frames).toFixed(3),
  };
}

// ---- run ----
const N = 6;
function agg(label, jitter) {
  const oldR = [], newR = [], trueR = [];
  // TRUE-path floor: the pendulum sampled at 60 Hz with zero network
  const trueOut = [];
  const dtT = 1 / 60;
  for (let f = 0; f < 12 * 60; f++) trueOut.push(stateTrue(f * dtT).p);
  const velT = [];
  for (let i = 1; i < trueOut.length; i++)
    velT.push([(trueOut[i][0]-trueOut[i-1][0])/dtT, (trueOut[i][1]-trueOut[i-1][1])/dtT, (trueOut[i][2]-trueOut[i-1][2])/dtT]);
  const accT = [];
  for (let i = 1; i < velT.length; i++)
    accT.push(Math.hypot(velT[i][0]-velT[i-1][0], velT[i][1]-velT[i-1][1], velT[i][2]-velT[i-1][2]));
  const floorAcc = [...accT].sort((a,b)=>a-b)[Math.floor(accT.length*0.95)];

  for (let i = 0; i < N; i++) {
    const stream = makeStream(12, jitter); // same stream fed to both variants
    oldR.push(replay(stream.map(s => ({...s})), "old"));
    newR.push(replay(stream.map(s => ({...s})), "new"));
  }
  const avg = (rs, k) => +(rs.reduce((a, r) => a + r[k], 0) / rs.length).toFixed(3);
  const mx = (rs, k) => +Math.max(...rs.map(r => r[k])).toFixed(3);
  console.log(`\n== ${label} ==  (true-path acceleration p95 floor: ${floorAcc.toFixed(3)} u/s²)`);
  console.log(`OLD  accP95 avg=${avg(oldR,'accP95')} max=${mx(oldR,'accP95')}  extrapShare avg=${avg(oldR,'extrapShare')}  arcErrMax max=${mx(oldR,'arcErrMax')}  devP95 avg=${avg(oldR,'devP95')}`);
  console.log(`NEW  accP95 avg=${avg(newR,'accP95')} max=${mx(newR,'accP95')}  extrapShare avg=${avg(newR,'extrapShare')}  arcErrMax max=${mx(newR,'arcErrMax')}  devP95 avg=${avg(newR,'devP95')}`);
  return { oldR, newR, floorAcc };
}

const j = agg("JITTERY LINK (prod profile: median 130, p95 ~340ms)", true);
const c = agg("CLEAN LINK (median 130, no spikes)", false);

let pass = 0, fail = 0;
const ok = (cond, l) => { if (cond) { pass++; console.log("  ok  " + l); } else { fail++; console.log("FAIL  " + l); } };
const mean = (rs, k) => rs.reduce((a, r) => a + r[k], 0) / rs.length;
ok(mean(j.newR, 'extrapShare') < mean(j.oldR, 'extrapShare'),
   `jittery: NEW extrapolates less than OLD (${mean(j.newR,'extrapShare')} vs ${mean(j.oldR,'extrapShare')})`);
ok(mean(j.newR, 'accP95') < mean(j.oldR, 'accP95'),
   `jittery: NEW acceleration spikes below OLD (${mean(j.newR,'accP95')} vs ${mean(j.oldR,'accP95')})`);
ok(mean(c.newR, 'accP95') <= mean(c.oldR, 'accP95') * 1.1,
   `clean: NEW not worse than OLD beyond noise (${mean(c.newR,'accP95')} vs ${mean(c.oldR,'accP95')})`);
ok(mean(j.newR, 'arcErrMax') < 1.5, `jittery: NEW stays on the rope arc (max ${mean(j.newR,'arcErrMax')}u)`);
ok(mean(c.newR, 'arcErrMax') < 1.5, `clean: NEW stays on the rope arc (max ${mean(c.newR,'arcErrMax')}u)`);
ok(mean(j.newR, 'devP95') < 2.5 && mean(c.newR, 'devP95') < 2.5,
   `fidelity: rendered path tracks the true swing (devP95 jitter ${mean(j.newR,'devP95')}u / clean ${mean(c.newR,'devP95')}u)`);
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
