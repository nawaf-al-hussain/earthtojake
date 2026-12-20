#!/usr/bin/env python3
"""Probe: on an UNPAUSED vs PAUSED watcher, does the engine still render
frames (canvas changes when we force a rope toggling), and do short CDP
evaluates work at all? Prints a timeline. Runs against BASE with a fresh room."""
import asyncio, base64, json, os, time, urllib.request
from playwright.async_api import async_playwright

BASE = os.environ.get("MP_BASE", "http://localhost:8788").rstrip("/")
ROOM = f"probe-{int(time.time())}"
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

async def ev(page, js, timeout=25, tries=3):
    for _ in range(tries):
        try:
            return await asyncio.wait_for(page.evaluate(js), timeout=timeout)
        except Exception as e:
            print("   ev fail:", str(e)[:120])
            await page.wait_for_timeout(1500)
    return None

async def join(page, name):
    await ev(page, "() => { const i = document.querySelector('#mp-name'); i.value = '" + name + "'; i.dispatchEvent(new Event('input', {bubbles:true})); }")
    await ev(page, "() => { const b = document.querySelector('#mp-join'); b.dispatchEvent(new PointerEvent('pointerdown', {bubbles:true})); b.click(); }")
    for _ in range(20):
        st = await ev(page, "() => document.querySelector('#mp-status')?.textContent", timeout=10)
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
        pa = await (await b1.new_context(viewport={"width": 640, "height": 360})).new_page()
        pb = await (await b2.new_context(viewport={"width": 480, "height": 270})).new_page()
        await pa.add_init_script(INIT)

        print("boot A…"); await boot(pa)
        print("boot B…"); await boot(pb)
        await ev(pb, SWING_PATCH, timeout=15)
        await join(pb, "B"); print("  B joined")
        await join(pa, "A"); print("  A joined")
        for _ in range(25):
            r = [x for x in roster() if x["s"]["m"] == "swing"]
            if r: print("  B swinging"); break
            await asyncio.sleep(1.0)
        # wait for rope on A
        for _ in range(20):
            st = await ev(pa, "() => { const g=[...window.__2d5.mp.ghosts.values()]; const gh=g[0]; return { n: g.length, rope: !!(gh&&gh.rope) }; }", timeout=15, tries=2)
            if st and st.get("rope"): print("  A sees ghost + rope"); break
            print("  …waiting ghost:", st)
            await asyncio.sleep(1.0)

        # CDP responsiveness probe: 3 short evaluates timed
        t0 = time.time()
        await ev(pa, "() => 1+1", timeout=15, tries=1)
        print(f"short evaluate took {time.time()-t0:.2f}s")

        # does the canvas keep changing while paused?
        CAP = """async () => {
          const cnv = document.getElementById('scene');
          const grab = () => { const g = cnv.getContext('webgl2') || cnv.getContext('webgl');
            const W = cnv.width, H = cnv.height, px = new Uint8Array(64*64*4);
            g.readPixels(W/2-32, H/2-32, 64, 64, g.RGBA, g.UNSIGNED_BYTE, px);
            let s = 0; for (let i = 0; i < px.length; i += 97) s += px[i] + px[i+2];
            return s; };
          const a = grab();
          await new Promise(r => setTimeout(r, 700));
          const b = grab();
          return { a, b, changed: a !== b };
        }"""
        res = await ev(pa, CAP, timeout=60, tries=2)
        print("unpaused canvas churn:", res)
        await ev(pa, "() => { window.__2d5.game.state.paused = true; }", timeout=15, tries=2)
        res = await ev(pa, CAP, timeout=60, tries=2)
        print("paused canvas churn:", res)
        await b1.close(); await b2.close()

asyncio.run(main())
