#!/usr/bin/env python3
"""Rope triangulation: where exactly does the rope stop rendering?
A) fresh scene + WHOLE ghost group + engine camera
B) engine scene + rope ATTACHED at root (world transform preserved)
C) fresh scene + plain Group(world transform) + rope
D) control: fresh scene + rope identity + ortho (known-good)
Each: render to fresh RT, read pixels at the projected wrist point."""
import asyncio, base64, json, os, time, urllib.request
from playwright.async_api import async_playwright

BASE = os.environ.get("MP_BASE", "https://prototype-five-pi-32.vercel.app").rstrip("/")
ROOM = f"tri-{int(time.time())}"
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

TRI = r"""
() => {
  try {
    const gh = [...window.__2d5.mp.ghosts.values()][0];
    if (!gh || !gh.rope) return { err: "no rope" };
    const T = window.__2d5.three, eng = window.__2d5.engine;
    const rope = gh.rope.mesh, group = gh.group;
    const W = 320, H = 180;
    const out = { variants: {} };

    const readAt = (rt, ndc, label) => {
      const px = Math.round((ndc.x * .5 + .5) * W), py = Math.round((ndc.y * .5 + .5) * H);
      if (px < 0 || px >= W || py < 0 || py >= H) return { skip: "offscreen", px, py };
      const buf = new Uint8Array(16 * 16 * 4);
      eng.renderer.readRenderTargetPixels(rt, Math.max(0, px - 8), Math.max(0, py - 8), 16, 16, buf);
      let cream = 0, bright = 0;
      for (let i = 0; i < buf.length; i += 4) {
        const r = buf[i], g = buf[i + 1], b = buf[i + 2];
        if (r > 175 && g > 155 && b > 105 && r >= b - 20) cream++;
        if (r > 120 || g > 120 || b > 120) bright++;
      }
      return { cream, bright, px, py };
    };

    const projectWrist = () => {
      const pos = gh.rope.pos.array;
      let mi = 0;
      for (let i = 0; i < pos.length; i += 3) if (pos[i + 1] < pos[mi + 1]) mi = i;
      return new T.V3(pos[mi], pos[mi + 1], pos[mi + 2]).applyMatrix4(rope.matrixWorld).project(eng.camera);
    };
    // make sure matrices are current
    eng.scene.updateMatrixWorld(true);

    const variants = [];
    // --- A: fresh scene + whole ghost group + engine camera
    {
      const sc = new (eng.scene.constructor)();
      const oldParent = group.parent;
      sc.add(group);
      const rt = new T.RT(W, H);
      eng.renderer.setRenderTarget(rt);
      eng.renderer.render(sc, eng.camera);
      eng.renderer.setRenderTarget(null);
      out.variants.A_groupFresh = readAt(rt, projectWrist());
      rt.dispose?.();
      oldParent.add(group);
    }
    // --- B: rope attached at engine scene root, world transform kept
    {
      eng.scene.attach(rope);
      const rt = new T.RT(W, H);
      eng.renderer.setRenderTarget(rt);
      eng.renderer.render(eng.scene, eng.camera);
      eng.renderer.setRenderTarget(null);
      out.variants.B_rootAttach = readAt(rt, projectWrist());
      rt.dispose?.();
      gh.group.add(rope); // back under the group (local transform recomputed by three)
    }
    // --- C: fresh scene + plain group w/ world transform + rope
    {
      const sc = new (eng.scene.constructor)();
      const g2 = new (group.constructor)();
      g2.position.copy(group.position); g2.rotation.copy(group.rotation); g2.scale.copy(group.scale);
      g2.add(rope);
      sc.add(g2);
      const rt = new T.RT(W, H);
      eng.renderer.setRenderTarget(rt);
      eng.renderer.render(sc, eng.camera);
      eng.renderer.setRenderTarget(null);
      out.variants.C_plainGroup = readAt(rt, projectWrist());
      rt.dispose?.();
      gh.group.add(rope);
    }
    // --- D: control — rope identity + ortho cam
    {
      const sc = new (eng.scene.constructor)();
      sc.add(rope);
      rope.position.set(0, 0, 0); rope.rotation.set(0, 0, 0); rope.scale.setScalar(1);
      const cam = new T.Ortho(-9, 9, 7, -7, 0.1, 100);
      cam.position.set(0, 0, 40); cam.lookAt(0, 0, 0);
      const rt = new T.RT(W, H);
      eng.renderer.setRenderTarget(rt);
      eng.renderer.render(sc, cam);
      eng.renderer.setRenderTarget(null);
      // project with the ORTHO cam for the read
      const localMid = new T.V3(0, 3, 0);
      out.variants.D_orthoIdentity = readAt(rt, localMid.project(cam));
      rt.dispose?.();
      gh.group.add(rope);
      rope.position.set(0, 0, 0); rope.rotation.set(0, 0, 0); rope.scale.setScalar(1);
    }
    out.groupPos = [+group.position.x.toFixed(1), +group.position.y.toFixed(1), +group.position.z.toFixed(1)];
    out.camPos = [+eng.camera.position.x.toFixed(1), +eng.camera.position.y.toFixed(1), +eng.camera.position.z.toFixed(1)];
    return out;
  } catch (e) { return { err: String(e && e.message || e), stack: String(e && e.stack || "").slice(0, 240) }; }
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

        print("booting B (watcher)…"); pidB = await boot(pb)
        await join(pb, "B")
        await b_set(pb, "() => { window.__2d5.game.motor.position.set(97, 437.5, 299); }")
        await b_set(pb, "() => { const L = window.__2d5.game.lens; L.reset({yaw: 1.05, pitch: 0.6, zoom: 3.2}); }")
        print("  B ready")
        for _ in range(30):
            r = [x for x in roster() if x["pid"] == pidA]
            if r and r[0]["s"]["m"] == "swing":
                print("  A swinging per server"); break
            await asyncio.sleep(1.0)
        await asyncio.sleep(4)

        res = await b_set(pb, TRI, timeout=120, tries=3)
        print("\n=== TRIANGULATION ===")
        print(json.dumps(res, indent=1))
        print("\nconsole errors:", json.dumps(errs[:8], indent=1) if errs else "none")
        await b1.close(); await b2.close()

asyncio.run(main())
