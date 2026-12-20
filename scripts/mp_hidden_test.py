#!/usr/bin/env python3
"""Hidden-tab heartbeat test on the live deployment.

A boots visibly (browser process 1). B boots (process 2), then document.hidden
is overridden to true — frame() now early-returns before netTick, so ONLY the
Web Worker heartbeat can keep B's presence alive. If the roster still holds
both pids after B has been 'hidden' for >20s, the background heartbeat works.
"""
import asyncio, json, time
from playwright.async_api import async_playwright

BASE = "https://prototype-five-pi-32.vercel.app"
ROOM = f"hiddentest-{int(time.time())}"

HIDE = """
Object.defineProperty(document, 'hidden', { get: () => true, configurable: true });
"""

async def boot(page, hide_after=False):
    await page.goto(f"{BASE}/?room={ROOM}", wait_until="domcontentloaded", timeout=60000)
    await page.wait_for_selector("#dawn.ready", state="attached", timeout=300000)
    for _ in range(60):
        try:
            if await asyncio.wait_for(page.evaluate("() => !!window.__2d5.mp"), timeout=20):
                break
        except Exception:
            pass
        await page.wait_for_timeout(2000)
    if hide_after:
        await page.evaluate(HIDE)
    pid = await asyncio.wait_for(page.evaluate("() => window.__2d5.mp.pid"), timeout=30)
    return pid

async def main():
    async with async_playwright() as p:
        b1 = await p.chromium.launch(headless=True, args=[
            "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
            "--disable-frame-rate-limit"])
        b2 = await p.chromium.launch(headless=True, args=[
            "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
            "--disable-frame-rate-limit"])
        ctx_a = await b1.new_context(viewport={"width": 640, "height": 360})
        await ctx_a.add_init_script("localStorage.setItem('mp-name','Nova');localStorage.setItem('mp-color','e85d4a')")
        pa = await ctx_a.new_page()
        ctx_b = await b2.new_context(viewport={"width": 640, "height": 360})
        await ctx_b.add_init_script("localStorage.setItem('mp-name','Kestrel');localStorage.setItem('mp-color','5aa2e8')")
        pb = await ctx_b.new_page()

        print("booting A (visible)…")
        t0 = time.time()
        pidA = await boot(pa)
        print(f"  A pid={pidA}  boot {time.time()-t0:.0f}s")

        print("booting B (goes hidden right after attach)…")
        t0 = time.time()
        pidB = await boot(pb, hide_after=True)
        print(f"  B pid={pidB}  boot {time.time()-t0:.0f}s  -> hidden from now")

        print("waiting 30s while B is hidden (2 TTL windows + margin)…")
        await asyncio.sleep(30)

        import urllib.request
        rows = json.load(urllib.request.urlopen(f"{BASE}/api/mp?room={ROOM}"))
        pids = sorted(r["pid"] for r in rows["players"])
        print("roster:", pids)
        ok = True
        if pidA not in pids:
            print("FAIL: A missing"); ok = False
        if pidB not in pids:
            print("FAIL: B missing while hidden — heartbeat dead"); ok = False
        if ok:
            print("OK  both players alive; B survived 30s hidden")

        # A should still see B as a ghost (ghost pid = the ghosts map KEY;
        # the ghost object itself carries name/pose only)
        g = None
        for _ in range(5):
            try:
                g = await asyncio.wait_for(pa.evaluate("""() => {
                    const mp = window.__2d5.mp;
                    return [...mp.ghosts].map(([pid, x]) => ({pid, name: x.name,
                        p: [+x.group.position.x.toFixed(1), +x.group.position.y.toFixed(1), +x.group.position.z.toFixed(1)]}));
                }"""), timeout=30)
                if g: break
            except Exception:
                pass
            await pa.wait_for_timeout(3000)
        print("A sees:", json.dumps(g))
        if g and any(x["pid"] == pidB for x in g):
            print("OK  A sees the hidden tab as a ghost")
        else:
            print("FAIL: A does not see hidden B"); ok = False

        await b1.close(); await b2.close()
        print("HIDDEN-TAB TEST:", "PASS" if ok else "FAIL")

asyncio.run(main())
