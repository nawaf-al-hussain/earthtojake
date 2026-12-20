#!/usr/bin/env python3
"""Rebuild-cycle probe: in real gameplay every release+re-catch runs
disposeRope() + makeRope(). Test whether rope build #2, #3... still render
(build once at first swing = proven; do rebuilds break rendering?)."""
import asyncio, json, os, time, urllib.request
from playwright.async_api import async_playwright

BASE = os.environ.get("MP_BASE", "https://prototype-five-pi-32.vercel.app").rstrip("/")
ROOM = f"reb-{int(time.time())}"
SWING_PATCH = open("/tmp/swing_patch.js").read()

REBUILD = r"""
async () => {
  try {
    const gh = [...window.__2d5.mp.ghosts.values()][0];
    if (!gh || !gh.rope) return { err: "no rope" };
    const T = window.__2d5.three, eng = window.__2d5.engine;
    const group = gh.group;
    const out = { builds: [] };
    const anchor = gh.sa.anchor || { x: group.position.x, y: group.position.y + 10, z: group.position.z };
    const gp = group.position;
    const mid = { x: (gp.x + anchor.x) / 2, y: (gp.y + anchor.y) / 2, z: (gp.z + anchor.z) / 2 };
    const cam = new T.Ortho(-10, 10, 10, -10, 0.5, 160);
    cam.position.set(mid.x, mid.y + 3, mid.z + 34);
    cam.lookAt(mid.x, mid.y, mid.z);
    const shoot = () => {
      eng.scene.updateMatrixWorld(true);
      const rt = new T.RT(256, 256);
      eng.renderer.setRenderTarget(rt);
      eng.renderer.render(eng.scene, cam);
      eng.renderer.setRenderTarget(null);
      const buf = new Uint8Array(256 * 256 * 4);
      eng.renderer.readRenderTargetPixels(rt, 0, 0, 256, 256, buf);
      rt.dispose?.();
      return buf;
    };
    const diff = (a, b) => {
      let d = 0;
      for (let i = 0; i < a.length; i += 4) {
        const x = Math.abs(a[i]-b[i]) + Math.abs(a[i+1]-b[i+1]) + Math.abs(a[i+2]-b[i+2]);
        if (x > 24) d++;
      }
      return d;
    };
    const hidden = () => { if (gh.rope) gh.rope.mesh.visible = false; const b = shoot(); if (gh.rope) gh.rope.mesh.visible = true; return b; };
    // freeze mp's per-frame rope streaming so only OUR rebuilds matter
    const realUpdate = gh.act.update;
    gh.act.update = () => {};
    // Baseline: current rope (build #1)
    const base = shoot(), baseHid = hidden();
    out.builds.push({ n: 1, diff: diff(base, baseHid) });
    // Simulate swing exit + re-entry: dispose + rebuild via the mod's own paths
    for (let n = 2; n <= 4; n++) {
      // swing exit: rope disposed (mp does this when mode leaves swing)
      const r = gh.rope;
      gh.rope = null;
      if (r) {
        if (r.mesh.parent) r.mesh.parent.remove(r.mesh);
        try { r.mesh.geometry.dispose?.(); } catch {}
        try { r.mesh.material.dispose?.(); } catch {}
      }
      // swing entry: build fresh + stream once (mimic makeRope+streamRope)
      // we can't call the mod's inner functions, so replicate via re-render:
      // instead, verify the DIFF after mp's own next rebuild by re-enabling
      // the update and letting it rebuild naturally.
      gh.act.update = realUpdate;
      // force a mode flip so mp rebuilds: swing -> air -> swing
      sa: {
        const sa = gh.sa;
        sa.mode = "air"; // next mp frame sees mode mismatch, then B still sends swing -> rebuild
      }
      // wait for mp frames to run (2 rAF ticks + netTick margin)
      await new Promise(res => setTimeout(res, 700));
      gh.act.update = () => {};
      const v = shoot(), h = hidden();
      out.builds.push({ n, diff: diff(v, h), ropeExists: !!gh.rope, ver: gh.rope?.pos.version });
    }
    gh.act.update = realUpdate;
    return out;
  } catch (e) { return { err: String(e && e.message || e), stack: String(e && e.stack || "").slice(0, 300) }; }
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
        errs = []
        pa.on("console", lambda m: (m.type == "error") and errs.append("A: " + m.text[:200]))

        print("booting A (watcher, paused)…"); pidA = await boot(pa)
        await b_set(pa, "() => { window.__2d5.game.state.paused = true; }")
        await join(pa, "A"); print("  A ready")
        print("booting B (swinger)…"); pidB = await boot(pb)
        await b_set(pb, "() => { window.__2d5.game.state.paused = true; }")
        await b_set(pb, SWING_PATCH)
        await join(pb, "B"); print("  B ready")
        for _ in range(30):
            r = [x for x in roster() if x["pid"] == pidB]
            if r and r[0]["s"]["m"] == "swing":
                print("  B swinging per server"); break
            await asyncio.sleep(1.0)
        await asyncio.sleep(3)

        res = await b_set(pa, REBUILD, timeout=150, tries=3)
        print("\n=== REBUILD CYCLE ===")
        print(json.dumps(res, indent=1))
        print("\nconsole errors:", json.dumps(errs[:8], indent=1) if errs else "none")
        await b1.close(); await b2.close()

asyncio.run(main())
