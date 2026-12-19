#!/usr/bin/env python3
"""Production end-to-end: room world clock on the REAL deployed stack.

Two SEPARATE browsers against the deployed site (real Neon-backed /api/mp).
A boots ~15 s before B and both join the same room; the mp mod records a
wall-clock-stamped log of the rendered world clock (out = u.time at the last
rendered frame). The two logs must contain wall-clock-matched pairs whose
`out` agree within 12 s — clients that booted minutes apart now render the
SAME ambient city phase. Also asserts the makeWeb hook is live in-page.
"""
import asyncio, json, os, sys, time
from playwright.async_api import async_playwright

BASE = "https://prototype-five-pi-32.vercel.app"
ROOM = f"prod-clock-{int(time.time())}"

INIT = """
HTMLCanvasElement.prototype.getContext = (function(orig){
  return function(type, attrs) {
    if (type === "webgl2" || type === "webgl")
      attrs = Object.assign({}, attrs || {}, { preserveDrawingBuffer: true });
    return orig.call(this, type, attrs);
  };
})(HTMLCanvasElement.prototype.getContext);
Object.defineProperty(navigator, 'deviceMemory', { get: () => 2, configurable: true });
window.__mpProbeOn = true;
"""

async def ev(page, js, timeout=30, tries=2):
    for _ in range(tries):
        try:
            return await asyncio.wait_for(page.evaluate(js), timeout=timeout)
        except Exception as e:
            print("   ev fail:", str(e)[:80], flush=True)
            await page.wait_for_timeout(1200)
    return None

async def boot(page, name, pid):
    page.on("pageerror", lambda e: print(f"    [{name} PAGEERROR]", str(e)[:200], flush=True))
    await page.add_init_script(
        f"try{{localStorage.setItem('mp-pid','{pid}')}}catch(e){{}};"
        f"try{{sessionStorage.setItem('mp-tab','{pid[-2:]}')}}catch(e){{}};")
    await page.add_init_script(INIT)
    await page.goto(f"{BASE}/?room={ROOM}", wait_until="domcontentloaded", timeout=90000)
    await page.wait_for_selector("#dawn.ready", state="attached", timeout=400000)
    for _ in range(90):
        try:
            if await asyncio.wait_for(page.evaluate("() => !!window.__2d5.mp"), timeout=25):
                break
        except Exception:
            pass
        await page.wait_for_timeout(2500)
    await ev(page, "() => { const i = document.querySelector('#mp-name'); i.value = '" + name + "'; const b = document.querySelector('#mp-join'); b.click(); }", timeout=30, tries=3)
    for _ in range(24):
        st = await ev(page, "() => (document.querySelector('#mp-status')||{}).textContent", timeout=25, tries=2)
        if st and "live" in st:
            return True
        await page.wait_for_timeout(1500)
    return False

async def main():
    async with async_playwright() as p:
        args = ["--use-gl=angle", "--use-angle=swiftshader",
                "--enable-unsafe-swiftshader", "--disable-frame-rate-limit"]
        b1 = await p.chromium.launch(headless=True, args=args)
        b2 = await p.chromium.launch(headless=True, args=args)
        pa = await (await b1.new_context(viewport={"width": 240, "height": 135})).new_page()
        pb = await (await b2.new_context(viewport={"width": 240, "height": 135})).new_page()

        print("boot A…", flush=True)
        assert await boot(pa, "A", "proda"), "A failed"
        print("  A live — 15 s…", flush=True)
        await asyncio.sleep(15)

        print("boot B (late)…", flush=True)
        assert await boot(pb, "B", "prodb"), "B failed"
        print("  B joined; settling 12 s…", flush=True)
        await asyncio.sleep(12)

        ok = {"age": False, "makeWeb": False, "clock": False, "time_uniform": False}

        ha = await ev(pa, "() => ({ age: window.__2d5.mp.roomAge, web: typeof window.__2d5.makeWeb, ping: window.__2d5.mp.ping })", timeout=45, tries=3)
        hb = await ev(pb, "() => ({ age: window.__2d5.mp.roomAge, web: typeof window.__2d5.makeWeb })", timeout=45, tries=3)
        print("  A:", json.dumps(ha), flush=True)
        print("  B:", json.dumps(hb), flush=True)
        if ha and hb:
            ok["age"] = ha.get("age") is not None and hb.get("age") is not None
            ok["makeWeb"] = ha.get("web") == "function" and hb.get("web") == "function"

        # let the logs accumulate
        await asyncio.sleep(20)
        REDUCE = "() => (window.__mpProbeLog||[]).map(x => [x.at, x.out, x.simT])"
        la = lb = None
        for _ in range(5):
            if la is None: la = await ev(pa, REDUCE, timeout=40, tries=1)
            if lb is None: lb = await ev(pb, REDUCE, timeout=40, tries=1)
            if la is not None and lb is not None: break
            await asyncio.sleep(3)
        if la and lb:
            pairs = [(a, b) for a in la for b in lb if abs(a[0] - b[0]) < 6000]
            if pairs:
                diffs = [abs(a[1] - b[1]) for a, b in pairs]
                best = min(diffs)
                a, b = pairs[diffs.index(best)]
                ok["clock"] = True
                ok["time_uniform"] = best < 12.0
                print(f"  {len(pairs)} matched pairs; best |out| delta {best:.2f}s "
                      f"(A out={a[1]:.1f} sim={a[2]:.1f} | B out={b[1]:.1f} sim={b[2]:.1f})", flush=True)
            else:
                print(f"  no overlapping pairs (A {len(la)}, B {len(lb)} samples)", flush=True)
        else:
            print("  logs unreadable", flush=True)

        print("\nRESULT:", json.dumps(ok), flush=True)
        print("PROBE", "PASS" if all(ok.values()) else "FAIL", flush=True)
        await b1.close(); await b2.close()
        return 0 if all(ok.values()) else 1

if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
