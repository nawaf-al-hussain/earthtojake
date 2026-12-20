#!/usr/bin/env python3
"""Aim B's lens at the swinging ghost and capture pixels (in-page toDataURL).
Sweeps a few yaw/pitch candidates to be convention-proof."""
import asyncio, base64, json, os, time, urllib.request
from playwright.async_api import async_playwright

BASE = os.environ.get("MP_BASE", "https://prototype-five-pi-32.vercel.app").rstrip("/")
ROOM = f"aim-{int(time.time())}"
DECK = [96, 435, 296.5]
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

ROPE_STATE = """() => {
  const gh = [...window.__2d5.mp.ghosts.values()][0];
  if (!gh) return { err: "no ghost" };
  const out = { mode: gh.mode, gp: [+gh.group.position.x.toFixed(1), +gh.group.position.y.toFixed(1), +gh.group.position.z.toFixed(1)] };
  const r = gh.rope;
  if (r) {
    const pos = r.pos.array;
    let min = 1e9, max = -1e9;
    for (let i = 0; i < pos.length; i += 3) { const y = pos[i + 1]; if (isFinite(y) && y < min) min = y; if (isFinite(y) && y > max) max = y; }
    out.rope = { visible: r.mesh.visible, posVer: r.pos.version, ySpan: [+min.toFixed(1), +max.toFixed(1)] };
  } else out.rope = null;
  return out;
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

async def aim(page, yaw, pitch, zoom=8.5):
    await b_set(page, f"() => {{ const L = window.__2d5.game.lens; L.reset({{yaw: {yaw}, pitch: {pitch}, zoom: {zoom}}}); }}", timeout=30, tries=3)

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
        await b_set(pb, f"() => {{ window.__2d5.game.motor.position.set({DECK[0]+2}, {DECK[1]}, {DECK[2]+4}); }}")
        print("  B ready")

        for _ in range(30):
            r = [x for x in roster() if x["pid"] == pidA]
            if r and r[0]["s"]["m"] == "swing":
                print("  A swinging per server"); break
            await asyncio.sleep(1.0)
        await asyncio.sleep(4)

        # yaw candidates: ghost NE of B (dx≈+14, dz≈+8). sweep sign conventions.
        candidates = [
            ("a", 1.03, 0.58), ("b", 1.03, -0.58),
            ("c", -2.11, 0.58), ("d", -2.11, -0.58),
            ("e", 4.17, 0.58), ("f", -1.03, -0.58),
        ]
        for tag, y, pch in candidates:
            await aim(pb, y, pch)
            await asyncio.sleep(2.2)
            st = await b_set(pb, ROPE_STATE, timeout=30, tries=3)
            ok = await grab_shot(pb, f"/tmp/aim_{tag}.png")
            print(f"[{tag}] yaw={y} pitch={pch} shot={ok} state={json.dumps(st)}")

        print("\nconsole errors:", json.dumps(errs[:8], indent=1) if errs else "none")
        await b1.close(); await b2.close()

asyncio.run(main())
