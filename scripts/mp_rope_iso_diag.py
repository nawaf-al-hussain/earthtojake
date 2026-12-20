#!/usr/bin/env python3
"""Rope isolation test: (1) render rope mesh + tag alone into an offscreen RT,
read pixels; (2) close-up screen shot of the ghost for tag-vs-rope comparison."""
import asyncio, base64, json, os, time, urllib.request
from playwright.async_api import async_playwright

BASE = os.environ.get("MP_BASE", "https://prototype-five-pi-32.vercel.app").rstrip("/")
ROOM = f"iso-{int(time.time())}"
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

CAPTURE_WRAP = """
() => {
  window.__mpFrames = 0; window.__mpShot = null;
  window.requestAnimationFrame = (function(orig){
    return function(cb){
      return orig(function(t){
        setTimeout(function(){
          cb(t);
          window.__mpFrames++;
          if (window.__mpFrames >= 1 && !window.__mpShot) {
            try {
              const c = document.getElementById('scene') || document.querySelector('canvas');
              window.__mpShot = c.toDataURL('image/png');
            } catch(e) { window.__mpShot = 'ERR:' + e; }
          }
        }, 300);
      });
    };
  })(window.requestAnimationFrame.bind(window));
}
"""

ISO_RENDER = r"""
() => {
  try {
    const gh = [...window.__2d5.mp.ghosts.values()][0];
    if (!gh || !gh.rope) return { err: "no rope" };
    const T = window.__2d5.three, eng = window.__2d5.engine;
    const out = {};
    // keep refs to put things back
    const rope = gh.rope.mesh, tag = gh.tag;
    const oldRopeParent = rope.parent, oldTagParent = tag ? tag.parent : null;
    const sc = new (eng.scene.constructor)();
    sc.name = "mp-iso-scene";
    sc.add(rope);
    if (tag) sc.add(tag);
    rope.position.set(0, 0, 0); rope.scale.setScalar(1); rope.rotation.set(0, 0, 0);
    if (tag) { tag.position.set(0, 2, 0); }
    const cam = new T.Ortho(-9, 9, 7, -7, 0.1, 100);
    cam.position.set(0, 0, 40); cam.lookAt(0, 0, 0);
    const rt = new T.RT(256, 256);
    eng.renderer.setRenderTarget(rt);
    eng.renderer.render(sc, cam);
    eng.renderer.setRenderTarget(null);
    const buf = new Uint8Array(256 * 256 * 4);
    eng.renderer.readRenderTargetPixels(rt, 0, 0, 256, 256, buf);
    let lit = 0, inkish = 0;
    for (let i = 0; i < buf.length; i += 4) {
      const r = buf[i], g = buf[i + 1], b = buf[i + 2];
      if (r > 40 || g > 40 || b > 40) lit++;
      if (r > 170 && g > 150 && b > 110 && b < r) inkish++;  // cream rope color
    }
    out.iso = { litPx: lit, creamPx: inkish, total: 256 * 256,
      bg: [buf[0], buf[1], buf[2], buf[3]] };
    // put everything back
    sc.remove(rope); (oldRopeParent || eng.scene).add(rope);
    if (tag) { sc.remove(tag); (oldTagParent || eng.scene).add(tag); }
    eng.renderer.setRenderTarget(null);
    rt.dispose?.();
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

async def grab_shot(page, path):
    await b_set(page, CAPTURE_WRAP, timeout=30, tries=3)
    for _ in range(30):
        data = await b_set(page, "() => window.__mpShot", timeout=30, tries=2)
        if data and data.startswith("data:image"):
            open(path, "wb").write(base64.b64decode(data.split(",", 1)[1]))
            return True
        await page.wait_for_timeout(900)
    return False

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
        await pa.add_init_script(INIT)
        await pb.add_init_script(INIT)
        errs = []
        pb.on("console", lambda m: (m.type == "error") and errs.append("B: " + m.text[:200]))

        print("booting A (swinger, paused)…"); pidA = await boot(pa)
        await b_set(pa, "() => { window.__2d5.game.state.paused = true; }")
        await b_set(pa, SWING_PATCH)
        await join(pa, "A"); print("  A ready")

        print("booting B (watcher)…"); pidB = await boot(pb)
        await join(pb, "B")
        print("  B ready")
        for _ in range(30):
            r = [x for x in roster() if x["pid"] == pidA]
            if r and r[0]["s"]["m"] == "swing":
                print("  A swinging per server"); break
            await asyncio.sleep(1.0)
        await asyncio.sleep(4)

        iso = await b_set(pb, ISO_RENDER, timeout=60, tries=3)
        print("\n=== ISOLATED ROPE+TAG RENDER ===")
        print(json.dumps(iso, indent=1))

        # close-up: park B under the arc and look up at the anchor
        await b_set(pb, "() => { window.__2d5.game.motor.position.set(97, 437.5, 299); }")
        await asyncio.sleep(1.5)
        await b_set(pb, "() => { const L = window.__2d5.game.lens; L.reset({yaw: 1.05, pitch: 0.72, zoom: 2.2}); }")
        await asyncio.sleep(2.5)
        ok = await grab_shot(pb, "/tmp/closeup.png")
        print("close-up shot:", ok)

        print("\nconsole errors:", json.dumps(errs[:8], indent=1) if errs else "none")
        await b1.close(); await b2.close()

asyncio.run(main())
