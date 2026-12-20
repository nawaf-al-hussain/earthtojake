#!/usr/bin/env python3
"""Pixel-truth rope diagnostic v2 — uses the repo's proven capture path
(preserveDrawingBuffer init-script + rAF-wrapped canvas.toDataURL), which
works on saturated swiftshader pages where Page.screenshot times out.
A swings (paused, patched fetch), B watches unpaused."""
import asyncio, base64, json, os, time, urllib.request
from playwright.async_api import async_playwright

BASE = os.environ.get("MP_BASE", "https://prototype-five-pi-32.vercel.app").rstrip("/")
ROOM = f"px-{int(time.time())}"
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

def shot_js():
    return "() => window.__mpShot"

ROPE_STATE = """() => {
  const gh = [...window.__2d5.mp.ghosts.values()][0];
  if (!gh) return { err: "no ghost" };
  const out = { mode: gh.mode, saMode: gh.sa?.mode,
    gp: [+gh.group.position.x.toFixed(1), +gh.group.position.y.toFixed(1), +gh.group.position.z.toFixed(1)],
    nBuf: gh.buf.length, ping: window.__2d5.mp.ping, stats: { ...window.__2d5.mp.stats } };
  const r = gh.rope;
  if (r) {
    const pos = r.pos.array;
    let min = 1e9, max = -1e9, n = 0;
    for (let i = 0; i < pos.length; i += 3) { const y = pos[i + 1]; if (!isFinite(y)) { n++; continue; } if (y < min) min = y; if (y > max) max = y; }
    out.rope = { visible: r.mesh.visible, posVer: r.pos.version, ySpan: [+min.toFixed(2), +max.toFixed(2)], nNaN: n,
      matProgram: !!r.mesh.material.program };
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

async def grab_shot(page, path, timeout=60):
    await b_set(page, CAPTURE_WRAP, timeout=30, tries=3)
    for _ in range(30):
        data = await b_set(page, shot_js(), timeout=30, tries=2)
        if data and data.startswith("data:image"):
            open(path, "wb").write(base64.b64decode(data.split(",", 1)[1]))
            return True
        if data and str(data).startswith("ERR"):
            print("  capture err:", data[:80]); return False
        await page.wait_for_timeout(1000)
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
        pb.on("console", lambda m: (m.type == "error") and errs.append("B: " + m.text[:220]))
        pa.on("console", lambda m: (m.type == "error") and errs.append("A: " + m.text[:220]))

        print("booting A (swinger, paused)…"); pidA = await boot(pa)
        await b_set(pa, "() => { window.__2d5.game.state.paused = true; }")
        await b_set(pa, SWING_PATCH)
        await join(pa, "A"); print("  A ready", pidA)

        print("booting B (watcher, UNPAUSED)…"); pidB = await boot(pb)
        await join(pb, "B"); print("  B ready", pidB)
        # park B on the deck nearest the swing plane
        await b_set(pb, f"() => {{ window.__2d5.game.motor.position.set({DECK[0]}, {DECK[1]}, {DECK[2]}); }}")

        for _ in range(30):
            r = [x for x in roster() if x["pid"] == pidA]
            if r and r[0]["s"]["m"] == "swing":
                print("  A swinging per server:", json.dumps(r[0]["s"]["p"]))
                break
            await asyncio.sleep(1.0)

        await asyncio.sleep(6)
        st = await b_set(pb, ROPE_STATE, timeout=30, tries=3)
        print("B ghost/rope state:", json.dumps(st))
        ok = await grab_shot(pb, "/tmp/px1.png")
        print("shot1:", ok)
        await asyncio.sleep(4)
        st2 = await b_set(pb, ROPE_STATE, timeout=30, tries=3)
        print("B ghost/rope state 2:", json.dumps(st2))
        ok = await grab_shot(pb, "/tmp/px2.png")
        print("shot2:", ok)
        print("\nconsole errors:", json.dumps(errs[:12], indent=1) if errs else "none")
        await b1.close(); await b2.close()

asyncio.run(main())
