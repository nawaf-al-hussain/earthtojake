#!/usr/bin/env python3
"""Rope fix-candidate matrix (paused watcher, ortho diff methodology):
V1: rope parented to ENGINE scene root (world-transform kept)
V2: rope under ghost group + position/normal setUsage(DynamicDrawUsage)
V3: rope under ghost group + userData.dynamic = true
V4: control — rope under ghost group as-is (expected dead)
Each: render engine scene with ortho cam ON the rope; diff vs rope hidden."""
import asyncio, json, os, time, urllib.request
from playwright.async_api import async_playwright

BASE = os.environ.get("MP_BASE", "https://prototype-five-pi-32.vercel.app").rstrip("/")
ROOM = f"fix-{int(time.time())}"
SWING_PATCH = open("/tmp/swing_patch.js").read()

FIXMATRIX = r"""
() => {
  try {
    const gh = [...window.__2d5.mp.ghosts.values()][0];
    if (!gh || !gh.rope) return { err: "no rope" };
    const T = window.__2d5.three, eng = window.__2d5.engine;
    const rope = gh.rope.mesh, group = gh.group;
    const out = {};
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
    const hidden = () => { rope.visible = false; const b = shoot(); rope.visible = true; return b; };
    const test = (label, setup, teardown) => {
      try {
        setup();
        const vis = shoot(), hid = hidden();
        out[label] = diff(vis, hid);
        teardown();
      } catch (e) { out[label + "_err"] = String(e && e.message || e); }
    };
    // mp keeps streaming while we test — freeze it so diffs are stable
    const realUpdate = gh.act.update;
    gh.act.update = () => {};
    const sa = gh.sa;
    // V4 control: as-is under group
    test("V4_group_asis", () => {}, () => {});
    // V1: engine scene root (world transform kept)
    test("V1_engineRoot", () => { eng.scene.attach(rope); }, () => { group.add(rope); });
    // V2: group + dynamic usage on streamed attrs
    test("V2_dynUsage", () => {
      gh.rope.pos.setUsage(384);  // THREE.DynamicDrawUsage value used by engine (Lo)
      gh.rope.nor.setUsage(384);
      gh.rope.pos.needsUpdate = true; gh.rope.nor.needsUpdate = true;
    }, () => {});
    // V3: group + userData.dynamic
    test("V3_userDyn", () => { rope.userData.dynamic = true; }, () => { rope.userData.dynamic = false; });
    // V1b: engine root + dynamic usage (both)
    test("V1b_rootPlusDyn", () => { eng.scene.attach(rope); gh.rope.pos.setUsage(384); gh.rope.nor.setUsage(384); }, () => { group.add(rope); });
    gh.act.update = realUpdate;
    out.parentNow = rope.parent === group ? "group" : (rope.parent?.name || "?");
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

        res = await b_set(pa, FIXMATRIX, timeout=150, tries=3)
        print("\n=== FIX CANDIDATE MATRIX (pixel diffs vs hidden) ===")
        print(json.dumps(res, indent=1))
        print("\nconsole errors:", json.dumps(errs[:8], indent=1) if errs else "none")
        await b1.close(); await b2.close()

asyncio.run(main())
