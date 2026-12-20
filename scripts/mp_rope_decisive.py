#!/usr/bin/env python3
"""Decisive rope experiment on an unpaused watcher B:
1. render engine.scene + engine.camera into a fresh RT (same as main render),
   read pixels around the rope's projected midpoint -> does the MAIN render
   path draw the rope at all?
2. draw-call/tri counters with rope present vs temporarily removed.
"""
import asyncio, base64, json, os, time, urllib.request
from playwright.async_api import async_playwright

BASE = os.environ.get("MP_BASE", "https://prototype-five-pi-32.vercel.app").rstrip("/")
ROOM = f"dec-{int(time.time())}"
SWING_PATCH = open("/tmp/swing_patch.js").read()

INIT = """
HTMLCanvasElement.prototype.getContext = (function(orig){
  return function(type, attrs) {
    if (type === "webgl2" || type === "webgl")
      attrs = Object.assign({}, attrs || {}, { preserveDrawingBuffer: true });
    return orig.call(this, type, attrs);
  };
})(HTMLCanvasElement.prototype.getContext);
"""

PROBE = r"""
() => {
  try {
    const gh = [...window.__2d5.mp.ghosts.values()][0];
    if (!gh || !gh.rope) return { err: "no rope" };
    const T = window.__2d5.three, eng = window.__2d5.engine;
    const out = {};
    // ---- 1. project rope midpoint with the ENGINE camera ----
    const pos = gh.rope.pos.array;
    let mi = -1;
    for (let i = 0; i < pos.length; i += 3) if (pos[i+1] > 6) { mi = i; break; }  // a point partway up the rope (local)
    const localMid = new T.V3(pos[mi], pos[mi+1], pos[mi+2]);
    const worldMid = localMid.clone().applyMatrix4(gh.rope.mesh.matrixWorld);
    const cam = eng.camera;
    const proj = worldMid.clone().project(cam);
    out.worldMid = [+worldMid.x.toFixed(1), +worldMid.y.toFixed(1), +worldMid.z.toFixed(1)];
    out.proj = [+proj.x.toFixed(2), +proj.y.toFixed(2), +proj.z.toFixed(2)];
    out.matrixWorldOK = !gh.rope.mesh.matrixWorld.elements.every((v, i) => v === (i%5 ? 0 : 1));
    out.mw = gh.rope.mesh.matrixWorld.elements.slice(12, 15).map(v => +v.toFixed(1));
    // ---- 2. render the engine scene with the engine camera into a fresh RT ----
    const rt = new T.RT(320, 180);
    eng.renderer.setRenderTarget(rt);
    eng.renderer.render(eng.scene, cam);
    eng.renderer.setRenderTarget(null);
    const px = Math.round((proj.x * .5 + .5) * 320), py = Math.round((proj.y * .5 + .5) * 180);
    const buf = new Uint8Array(64 * 64 * 4);
    const cx = Math.max(0, Math.min(320 - 64, px - 32)), cy = Math.max(0, Math.min(180 - 64, py - 32));
    eng.renderer.readRenderTargetPixels(rt, cx, cy, 64, 64, buf);
    let cream = 0, lit = 0;
    for (let i = 0; i < buf.length; i += 4) {
      const r = buf[i], g = buf[i+1], b = buf[i+2];
      if (r > 170 && g > 150 && b > 100 && r >= b) cream++;
      if (r > 40 || g > 40 || b > 40) lit++;
    }
    out.sceneRT = { creamPx: cream, litPx: lit, at: [cx, cy], wantPx: [px, py] };
    rt.dispose?.();
    return out;
  } catch (e) { return { err: String(e && e.message || e), stack: String(e && e.stack || "").slice(0, 240) }; }
}"""

CALLS = r"""
() => {
  // rAF-wrap: sample renderer.info right after each real frame
  const eng = window.__2d5.engine;
  const gh = [...window.__2d5.mp.ghosts.values()][0];
  window.__calls = [];
  let phase = 0; // 0-9 with rope, 10-19 without, 20-29 restored
  window.requestAnimationFrame = (function(orig){
    return function(cb){
      return orig(function(t){
        setTimeout(function(){
          cb(t);
          try {
            const info = eng.renderer.info.render;
            const ropeIn = !!(gh && gh.rope && gh.rope.mesh.parent);
            window.__calls.push({ ph: phase, c: info.calls, tri: info.triangles, ropeIn });
            if (++phase === 10 && gh.rope) { gh.rope.mesh.visible = false; }
            if (phase === 20 && gh.rope) { gh.rope.mesh.visible = true; }
            if (phase >= 30) return;
          } catch (e) { window.__calls.push({ err: String(e) }); }
        }, 120);
      });
    };
  })(window.requestAnimationFrame.bind(window));
  return "armed";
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
        except Exception as e:
            print("  b_set fail:", str(e)[:150])
            await page.wait_for_timeout(2000)
    return None

async def join(page, name):
    await b_set(page, "() => { const i = document.querySelector('#mp-name'); i.value = '" + name + "'; i.dispatchEvent(new Event('input', {bubbles:true})); }")
    await b_set(page, "() => { const b = document.querySelector('#mp-join'); b.dispatchEvent(new PointerEvent('pointerdown', {bubbles:true})); b.click(); }")
    for _ in range(20):
        st = await b_set(page, "() => document.querySelector('#mp-status')?.textContent")
        if st and "live" in st:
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
        pa = await (await b1.new_context(viewport={"width": 480, "height": 270})).new_page()
        pb = await (await b2.new_context(viewport={"width": 480, "height": 270})).new_page()
        await pa.add_init_script(INIT); await pb.add_init_script(INIT)
        errs = []
        pb.on("console", lambda m: (m.type == "error") and errs.append("B: " + m.text[:200]))

        print("booting A (swinger, paused)…"); pidA = await boot(pa)
        await b_set(pa, "() => { window.__2d5.game.state.paused = true; }")
        await b_set(pa, SWING_PATCH)
        await join(pa, "A"); print("  A ready")

        print("booting B (watcher, unpaused)…"); pidB = await boot(pb)
        await join(pb, "B"); print("  B ready")
        for _ in range(30):
            r = [x for x in roster() if x["pid"] == pidA]
            if r and r[0]["s"]["m"] == "swing":
                print("  A swinging per server"); break
            await asyncio.sleep(1.0)
        await asyncio.sleep(4)

        res = await b_set(pb, PROBE, timeout=90, tries=3)
        print("\n=== SCENE-RT PROJECTION PROBE ===")
        print(json.dumps(res, indent=1))

        arm = await b_set(pb, CALLS, timeout=40, tries=3)
        print("armed:", arm)
        await asyncio.sleep(8)
        calls = await b_set(pb, "() => window.__calls", timeout=60, tries=3)
        print("\n=== DRAW-CALL PHASES (0-9 rope visible, 10-19 hidden, 20-29 restored) ===")
        if calls:
            for ph in range(0, 30, 10):
                seg = [c for c in calls if c.get("ph") == ph]
                if seg:
                    cs = sorted(set(c["c"] for c in seg))
                    tr = sorted(set(c["tri"] for c in seg))
                    print(f"phase {ph}-{ph+9}: calls={cs[:6]} triangles={tr[:6]}")
        print("\nconsole errors:", json.dumps(errs[:8], indent=1) if errs else "none")
        await b1.close(); await b2.close()

asyncio.run(main())
