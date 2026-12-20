#!/usr/bin/env python3
"""Rope visibility final localization: aim B's lens at the swinging ghost,
then compare (a) pixels of a fresh engine.scene->RT render at the rope's
projected position vs (b) pixels of the ACTUAL on-screen frame at the same
position. Also dump a screen shot for visual reference."""
import asyncio, base64, json, os, time, urllib.request
from playwright.async_api import async_playwright

BASE = os.environ.get("MP_BASE", "https://prototype-five-pi-32.vercel.app").rstrip("/")
ROOM = f"cmp-{int(time.time())}"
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

# Runs INSIDE the rAF wrap? No — runs right after a captured frame via a flag.
CMP = r"""
() => {
  try {
    const gh = [...window.__2d5.mp.ghosts.values()][0];
    if (!gh || !gh.rope) return { err: "no rope" };
    const T = window.__2d5.three, eng = window.__2d5.engine;
    const out = {};
    // rope sample point: the LOWEST local-Y vertex (wrist end, near the body)
    const pos = gh.rope.pos.array;
    let mi = 0;
    for (let i = 0; i < pos.length; i += 3) if (pos[i+1] < pos[mi+1]) mi = i;
    const localPt = new T.V3(pos[mi], pos[mi+1], pos[mi+2]);
    const worldPt = localPt.clone().applyMatrix4(gh.rope.mesh.matrixWorld);
    const cam = eng.camera;
    const proj = worldPt.clone().project(cam);
    out.proj = [+proj.x.toFixed(2), +proj.y.toFixed(2), +proj.z.toFixed(2)];
    out.worldPt = [+worldPt.x.toFixed(1), +worldPt.y.toFixed(1), +worldPt.z.toFixed(1)];
    if (Math.abs(proj.x) > 0.9 || Math.abs(proj.y) > 0.9)
      return { ...out, warn: "rope point outside view" };
    const W = 320, H = 180;
    // (a) fresh scene RT
    const rt = new T.RT(W, H);
    eng.renderer.setRenderTarget(rt);
    eng.renderer.render(eng.scene, cam);
    eng.renderer.setRenderTarget(null);
    const px = Math.round((proj.x * .5 + .5) * W), py = Math.round((proj.y * .5 + .5) * H);
    const buf = new Uint8Array(12 * 12 * 4);
    eng.renderer.readRenderTargetPixels(rt, Math.max(0,px-6), Math.max(0,py-6), 12, 12, buf);
    out.rtBlock = Array.from(buf.slice(0, 16 * 4));
    let creamRT = 0;
    for (let i = 0; i < buf.length; i += 4) { const r=buf[i],g=buf[i+1],b=buf[i+2]; if (r>180&&g>160&&b>110) creamRT++; }
    out.creamRT = creamRT;
    rt.dispose?.();
    // (b) on-screen pixels: the canvas preserved-drawing-buffer read
    const cv = document.getElementById('scene') || document.querySelector('canvas');
    const g2 = cv.getContext('webgl2') || cv.getContext('webgl');
    const W2 = cv.width, H2 = cv.height;
    const px2 = Math.round((proj.x * .5 + .5) * W2), py2 = Math.round((proj.y * .5 + .5) * H2);
    const pb2 = new Uint8Array(12 * 12 * 4);
    g2.readPixels(Math.max(0,px2-6), Math.max(0,py2-6), 12, 12, g2.RGBA, g2.UNSIGNED_BYTE, pb2);
    out.screenBlock = Array.from(pb2.slice(0, 16 * 4));
    let creamScr = 0;
    for (let i = 0; i < pb2.length; i += 4) { const r=pb2[i],g=pb2[i+1],b=pb2[i+2]; if (r>180&&g>160&&b>110) creamScr++; }
    out.creamScreen = creamScr;
    out.canvasSize = [W2, H2];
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
        print("  B ready")
        for _ in range(30):
            r = [x for x in roster() if x["pid"] == pidA]
            if r and r[0]["s"]["m"] == "swing":
                print("  A swinging per server"); break
            await asyncio.sleep(1.0)
        await asyncio.sleep(3)
        # aim up at the rope region
        await b_set(pb, "() => { const L = window.__2d5.game.lens; L.reset({yaw: 1.05, pitch: 0.62, zoom: 3.4}); }")
        await asyncio.sleep(2.5)

        res = await b_set(pb, CMP, timeout=90, tries=3)
        print("\n=== RT vs SCREEN comparison ===")
        print(json.dumps(res, indent=1))

        ok = await grab_shot(pb, "/tmp/cmp_screen.png")
        print("screen shot:", ok)
        print("\nconsole errors:", json.dumps(errs[:8], indent=1) if errs else "none")
        await b1.close(); await b2.close()

asyncio.run(main())
