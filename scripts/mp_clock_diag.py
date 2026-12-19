#!/usr/bin/env python3
"""Single-page diagnostic: does the engine render wrap actually own u.time?"""
import asyncio, os, subprocess, signal, time, sys
from playwright.async_api import async_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = 8793
BASE = f"http://localhost:{PORT}"

INIT = """
HTMLCanvasElement.prototype.getContext = (function(orig){
  return function(type, attrs) {
    if (type === "webgl2" || type === "webgl")
      attrs = Object.assign({}, attrs || {}, { preserveDrawingBuffer: true });
    return orig.call(this, type, attrs);
  };
})(HTMLCanvasElement.prototype.getContext);
"""

async def ev(page, js, timeout=30, tries=2):
    for _ in range(tries):
        try:
            return await asyncio.wait_for(page.evaluate(js), timeout=timeout)
        except Exception as e:
            print("   ev fail:", str(e)[:90])
            await page.wait_for_timeout(1200)
    return None

async def main():
    api = subprocess.Popen(
        ["node", os.path.join(ROOT, "scripts", "local_api_server.mjs")],
        env={**os.environ, "PORT": str(PORT)},
        cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    try:
        for _ in range(40):
            try:
                import urllib.request
                urllib.request.urlopen(f"{BASE}/index.html", timeout=2); break
            except Exception: time.sleep(0.25)
        async with async_playwright() as p:
            b = await p.chromium.launch(headless=True, args=[
                "--use-gl=angle", "--use-angle=swiftshader",
                "--enable-unsafe-swiftshader", "--disable-frame-rate-limit"])
            pg = await (await b.new_context(viewport={"width": 480, "height": 270})).new_page()
            await pg.add_init_script(INIT)
            await pg.goto(f"{BASE}/", wait_until="domcontentloaded", timeout=60000)
            await pg.wait_for_selector("#dawn.ready", state="attached", timeout=300000)
            for _ in range(60):
                try:
                    if await asyncio.wait_for(pg.evaluate("() => !!window.__2d5.mp"), timeout=20):
                        break
                except Exception: pass
                await pg.wait_for_timeout(2000)
            await ev(pg, "() => { const i=document.querySelector('#mp-name'); i.value='D'; const b=document.querySelector('#mp-join'); b.click(); }")
            await asyncio.sleep(8)
            for k in range(6):
                r = await ev(pg, """() => ({
                    t: window.__2d5.engine.u.time.value,
                    wrap: window.__2d5.mp.wrapDbg,
                    off: window.__2d5.mp.clockOffset,
                    age: window.__2d5.mp.roomAge,
                    hidden: document.hidden,
                })""")
                print(f"[{k}] {r}")
                await asyncio.sleep(3)
            await b.close()
    finally:
        api.send_signal(signal.SIGTERM)

asyncio.run(main())
