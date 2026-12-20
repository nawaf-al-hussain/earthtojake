#!/usr/bin/env python3
"""Swing/web diagnostic on the live deployment.

B plays back an ANALYTIC pendulum swing through the real netcode (fetch-patch
rewrites B's outgoing presence row with exact arc positions/velocities/mode).
A records, in-page (rAF sampler), everything about the rendered ghost:
  * gh.rope existence, mesh parent/visible, geometry bounds + stream versions
  * whether the rope mesh actually renders (onBeforeRender counter)
  * ghost group positions per frame (smoothness)
  * snapshot buffer (offline re-simulation of the interp math)
"""
import asyncio, json, os, time, urllib.request
from playwright.async_api import async_playwright

BASE = os.environ.get("MP_BASE", "https://prototype-five-pi-32.vercel.app").rstrip("/")
ROOM = f"swing-{int(time.time())}"
DECK = [96, 435, 296.5]

SWING_PATCH = """
(() => {
  const realFetch = window.fetch.bind(window);
  const sim = window.__swingSim = {
    t0: performance.now(),
    anchor: [100, 452, 300],   // above the deck
    L: 12, speed: 1.05, amp: 1.12, azim: Math.PI / 7,
  };
  window.fetch = function(url, opts) {
    try {
      if (typeof url === "string" && url.includes("/api/mp") && opts && typeof opts.body === "string") {
        const body = JSON.parse(opts.body);
        if (body && body.s) {
          const t = (performance.now() - sim.t0) / 1000;
          const th = Math.sin(t * sim.speed) * sim.amp;      // pendulum angle
          const dth = Math.cos(t * sim.speed) * sim.speed * sim.amp;
          const dx = Math.cos(sim.azim), dz = Math.sin(sim.azim);
          const px = sim.anchor[0] + dx * Math.sin(th) * sim.L;
          const py = sim.anchor[1] - Math.cos(th) * sim.L;
          const pz = sim.anchor[2] + dz * Math.sin(th) * sim.L;
          const vx = dx * Math.cos(th) * dth * sim.L;
          const vy = Math.sin(th) * dth * sim.L;
          const vz = dz * Math.cos(th) * dth * sim.L;
          body.s = {
            p: [+px.toFixed(1), +py.toFixed(1), +pz.toFixed(1)],
            v: [+vx.toFixed(1), +vy.toFixed(1), +vz.toFixed(1)],
            yaw: +Math.atan2(vx, vz).toFixed(3), run: 8,
            m: "swing", a: sim.anchor, h: 1, tn: 1, dv: 0, cl: 0, td: 99,
          };
          opts = { ...opts, body: JSON.stringify(body) };
        }
      }
    } catch {}
    return realFetch(url, opts);
  };
})()
"""

ROPE_RECORDER = """
(() => {
  const rec = window.__ropeRec = { frames: [], ropeRenders: 0, hookTries: 0 };
  const tick = () => {
    try {
      const mp = window.__2d5.mp;
      const gh = [...mp.ghosts.values()][0];
      if (!gh) { requestAnimationFrame(tick); return; }
      if (gh.rope && !rec.hooked) {
        try { gh.rope.mesh.onBeforeRender = () => rec.ropeRenders++; rec.hooked = true; } catch {}
      }
      rec.hookTries++;
      const f = { t: performance.now(), mode: gh.mode, nBuf: gh.buf.length };
      const gp = gh.group.position;
      f.gp = [+gp.x.toFixed(2), +gp.y.toFixed(2), +gp.z.toFixed(2)];
      f.yaw = +gh.yawS?.toFixed(2 ?? 0);
      const sa = gh.sa || {};
      f.saMode = sa.mode, f.saAnchor = sa.anchor ? [+sa.anchor.x.toFixed(1), +sa.anchor.y.toFixed(1), +sa.anchor.z.toFixed(1)] : null;
      f.saVel = sa.velocity ? [+sa.velocity.x.toFixed(1), +sa.velocity.y.toFixed(1), +sa.velocity.z.toFixed(1)] : null;
      const r = gh.rope;
      if (r) {
        const pos = r.pos.array, nor = r.nor.array, g = r.mesh.geometry;
        let minX = 1e9, minY = 1e9, minZ = 1e9, maxX = -1e9, maxY = -1e9, maxZ = -1e9, nNaN = 0;
        for (let i = 0; i < pos.length; i += 3) {
          const x = pos[i], y = pos[i+1], z = pos[i+2];
          if (!isFinite(x) || !isFinite(y) || !isFinite(z)) { nNaN++; continue; }
          if (x < minX) minX = x; if (x > maxX) maxX = x;
          if (y < minY) minY = y; if (y > maxY) maxY = y;
          if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
        }
        f.rope = {
          visible: r.mesh.visible,
          parent: r.mesh.parent ? (r.mesh.parent.name || "?") : null,
          inScene: (() => { let p = r.mesh, n = 0; while (p && n++ < 9) { if (p === __2d5.engine.scene) return true; p = p.parent; } return false; })(),
          posVer: r.pos.version, norVer: r.norVer ?? r.nor.version,
          span: [+minX.toFixed(2), +minY.toFixed(2), +minZ.toFixed(2), +maxX.toFixed(2), +maxY.toFixed(2), +maxZ.toFixed(2)],
          nNaN, nrmMax: Math.max(Math.abs(nor[0]), Math.abs(nor[1]), Math.abs(nor[2])),
          matType: r.mesh.material?.type, castShadow: r.mesh.castShadow,
          frustumCulled: r.mesh.frustumCulled,
        };
      } else f.rope = null;
      rec.frames.push(f);
      if (rec.frames.length > 4000) rec.frames.shift();
    } catch (e) { rec.frames.push({ err: String(e && e.message || e) }); }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  return "recorder on";
})()
"""

BUF_SNAP = """() => {
  const gh = [...window.__2d5.mp.ghosts.values()][0];
  if (!gh) return null;
  return { buf: gh.buf.map(s => ({ t: Math.round(s.t), p: s.p, v: s.v, yaw: +s.yaw.toFixed(2), run: s.run, m: s.m, a: s.a, h: s.h, tn: s.tn })),
           rd: window.__2d5.mp.renderDelay, ping: window.__2d5.mp.ping,
           stats: { ...window.__2d5.mp.stats } };
}"""

def roster():
    try:
        return json.load(urllib.request.urlopen(f"{BASE}/api/mp?room={ROOM}", timeout=10))["players"]
    except Exception:
        return []

async def boot(page):
    await page.goto(f"{BASE}/?room={ROOM}", wait_until="domcontentloaded", timeout=60000)
    await page.wait_for_selector("#dawn.ready", state="attached", timeout=300000)
    for _ in range(60):
        try:
            if await asyncio.wait_for(page.evaluate("() => !!window.__2d5.mp"), timeout=20):
                return await asyncio.wait_for(page.evaluate("() => window.__2d5.mp.pid"), timeout=20)
        except Exception:
            pass
        await page.wait_for_timeout(2000)
    return None

async def b_set(page, js, timeout=40, tries=6):
    for _ in range(tries):
        try:
            return await asyncio.wait_for(page.evaluate(js), timeout=timeout)
        except Exception:
            await page.wait_for_timeout(2000)
    return None

async def join(page, name):
    await b_set(page, "() => { const i = document.querySelector('#mp-name'); i.value = 'SW' + Math.floor(Math.random()*90+10); i.dispatchEvent(new Event('input', {bubbles:true})); }")
    await b_set(page, "() => { const b = document.querySelector('#mp-join'); b.dispatchEvent(new PointerEvent('pointerdown', {bubbles:true})); b.click(); }")
    for _ in range(20):
        st = await b_set(page, "() => document.querySelector('#mp-status')?.textContent")
        if st and ("live" in st or "room" in st.lower()):
            return st
        await page.wait_for_timeout(1000)
    return None

async def main():
    async with async_playwright() as p:
        b1 = await p.chromium.launch(headless=True, args=[
            "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
            "--disable-frame-rate-limit"])
        b2 = await p.chromium.launch(headless=True, args=[
            "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
            "--disable-frame-rate-limit"])
        pa = await (await b1.new_context(viewport={"width": 640, "height": 360})).new_page()
        pb = await (await b2.new_context(viewport={"width": 640, "height": 360})).new_page()
        pa.on("console", lambda m: m.type == "error" and print("A console:", m.text[:200]))
        pb.on("console", lambda m: m.type == "error" and print("B console:", m.text[:200]))

        print("booting A…"); t0 = time.time()
        pidA = await boot(pa)
        await b_set(pa, "() => { window.__2d5.game.state.paused = true; }")
        print(f"  A pid={pidA} boot {time.time()-t0:.0f}s (paused)")
        stA = await join(pa, "A")
        print("  A join:", stA)

        print("booting B…"); t0 = time.time()
        pidB = await boot(pb)
        await b_set(pb, "() => { window.__2d5.game.state.paused = true; }")
        await b_set(pb, SWING_PATCH)                       # swing playback, armed at t0=now
        await b_set(pb, f"() => {{ window.__2d5.game.motor.position.set({DECK[0]},{DECK[1]},{DECK[2]}); }}")
        stB = await join(pb, "B")
        print(f"  B pid={pidB} boot {time.time()-t0:.0f}s (paused, swing sim armed)")
        for _ in range(30):
            r = [x for x in roster() if x["pid"] == pidB]
            if r and r[0]["s"]["m"] == "swing":
                print(f"  server sees B swinging at {json.dumps(r[0]['s']['p'])}")
                break
            await asyncio.sleep(1.0)
        else:
            print("  WARNING: server never saw B swing:", json.dumps(roster())[:300])

        await asyncio.sleep(2)
        print("installing rope recorder on A…")
        print("  ", await b_set(pa, ROPE_RECORDER, timeout=30))
        t0 = time.time()
        await asyncio.sleep(16)
        rec = await b_set(pa, "() => { const r = window.__2d5.ropeRecDump = { ropeRenders: window.__ropeRec.ropeRenders, hooked: window.__ropeRec.hooked, n: window.__ropeRec.frames.length, frames: window.__ropeRec.frames.slice(-700) }; window.__ropeRec.frames.length = 0; return r; }", timeout=60, tries=3)
        dur = time.time() - t0
        buf = await b_set(pa, BUF_SNAP, timeout=60, tries=3)
        print(f"recorded {rec['n']} frames in {dur:.0f}s, ropeRenders={rec['ropeRenders']}, hooked={rec['hooked']}")

        frames = [f for f in rec["frames"] if "err" not in f]
        errs = [f for f in rec["frames"] if "err" in f]
        if errs: print("frame errors:", errs[:3])
        json.dump({"frames": frames, "buf": buf, "ropeRenders": rec["ropeRenders"], "room": ROOM},
                  open("/tmp/swing_diag.json", "w"))

        # quick rope summary
        withrope = [f for f in frames if f.get("rope")]
        print(f"\nframes with rope object: {len(withrope)}/{len(frames)} (mode swing frames: {sum(1 for f in frames if f.get('saMode')=='swing')})")
        if withrope:
            f = withrope[-1]
            print("last rope frame:", json.dumps(f, indent=1)[:800])
            vis = sum(1 for x in withrope if x["rope"]["visible"])
            renders = rec["ropeRenders"]
            print(f"rope visible frames: {vis}/{len(withrope)} | onBeforeRender fires: {renders}")
        else:
            print("!! rope NEVER created — makeRope failing or swing mode never set on ghost")
            modes = {}
            for f in frames: modes[f.get("saMode")] = modes.get(f.get("saMode"), 0) + 1
            print("ghost saModes seen:", modes)

        # ghost motion summary
        gps = [f["gp"] for f in frames if f.get("gp")]
        if len(gps) > 3:
            jumps = []
            for i in range(1, len(gps)):
                d = ((gps[i][0]-gps[i-1][0])**2 + (gps[i][1]-gps[i-1][1])**2 + (gps[i][2]-gps[i-1][2])**2) ** 0.5
                jumps.append(d)
            import statistics
            print(f"\ngroup pos: {len(gps)} frames, median/frame jump={statistics.median(jumps):.3f}u, max={max(jumps):.3f}u")
            big = [(i, round(d, 2)) for i, d in enumerate(jumps) if d > 0.5]
            print("jumps >0.5u:", big[:20], f"({len(big)} total)")

        await b1.close(); await b2.close()

asyncio.run(main())
