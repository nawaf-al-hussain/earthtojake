#!/usr/bin/env python3
"""Probe: shared room world clock + ghost web via the game's own renderer.

Two SEPARATE browsers, one room. The mp mod records a tiny per-frame snapshot
into window.__mpProbe when the harness sets window.__mpProbeOn, so polling is
one flat-object read (CDP round-trips stall on busy swiftshader pages).

Phase 1: A boots and runs ~14 s before B boots, so B's local sim clock starts
far behind. With the fix both pages render the ambient city on the SAME room
clock: recorded `out` (u.time at the last rendered frame) must match across
pages while B's own sim time (`simT`) stays far behind.
Phase 2: B is forced into a swing (server-side test hook rewrites B's presence
row). A must record the ghost posing as swing, acquire a game-renderer web
instance (web: true) and stream ink into its Silverpoint mesh (ink.d > 0).
"""
import asyncio, json, os, sys, time, urllib.request, subprocess, signal
from playwright.async_api import async_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = 8788
BASE = f"http://localhost:{PORT}"
ROOM = f"clockweb-{int(time.time())}"

INIT = """
HTMLCanvasElement.prototype.getContext = (function(orig){
  return function(type, attrs) {
    if (type === "webgl2" || type === "webgl")
      attrs = Object.assign({}, attrs || {}, { preserveDrawingBuffer: true });
    return orig.call(this, type, attrs);
  };
})(HTMLCanvasElement.prototype.getContext);
// force the game's LOW quality path (vG checks navigator.deviceMemory <= 4):
// swiftshader pages otherwise run ~3 s/frame and even CDP buffer reads stall
Object.defineProperty(navigator, 'deviceMemory', { get: () => 2, configurable: true });
window.__mpProbeOn = true;
"""

PID_A = "probea-aaaa"
PID_B = "probeb-bbbb"
SEED = lambda pid, tab: (
    f"try{{localStorage.setItem('mp-pid','{pid}')}}catch(e){{}};"
    f"try{{sessionStorage.setItem('mp-tab','{tab}')}}catch(e){{}};")

async def ev(page, js, timeout=30, tries=2):
    for _ in range(tries):
        try:
            return await asyncio.wait_for(page.evaluate(js), timeout=timeout)
        except Exception as e:
            print("   ev fail:", str(e)[:80], flush=True)
            await page.wait_for_timeout(1000)
    return None

async def boot(page, name, seed):
    page.on("console", lambda m: print(f"    [{name}:{m.type}]", m.text[:200], flush=True)
            if m.type == "error" else None)
    page.on("pageerror", lambda e: print(f"    [{name} PAGEERROR]", str(e)[:240], flush=True))
    await page.add_init_script(seed)
    await page.add_init_script(INIT)
    await page.goto(f"{BASE}/?room={ROOM}", wait_until="domcontentloaded", timeout=90000)
    await page.wait_for_selector("#dawn.ready", state="attached", timeout=400000)
    for _ in range(90):
        try:
            if await asyncio.wait_for(page.evaluate("() => !!window.__2d5.mp"), timeout=25):
                pid = await asyncio.wait_for(page.evaluate("() => window.__2d5.mp.pid"), timeout=25)
                break
        except Exception:
            pass
        await page.wait_for_timeout(2500)
    else:
        return None
    await ev(page, "() => { const i = document.querySelector('#mp-name'); i.value = '" + name + "'; const b = document.querySelector('#mp-join'); b.click(); }", timeout=30, tries=3)
    for _ in range(24):
        st = await ev(page, "() => (document.querySelector('#mp-status')||{}).textContent", timeout=25, tries=2)
        if st and "live" in st:
            return pid
        await page.wait_for_timeout(1500)
    return pid

async def main():
    api = subprocess.Popen(
        ["node", os.path.join(ROOT, "scripts", "local_api_server.mjs")],
        env={**os.environ, "PORT": str(PORT), "SWING_PID": PID_B + "-bbbb", "SWING_ANCHOR": "60,55,-40"},
        cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        for _ in range(60):
            try:
                urllib.request.urlopen(f"{BASE}/index.html", timeout=2); break
            except Exception: time.sleep(0.25)
        async with async_playwright() as p:
            args = ["--use-gl=angle", "--use-angle=swiftshader",
                    "--enable-unsafe-swiftshader", "--disable-frame-rate-limit"]
            b1 = await p.chromium.launch(headless=True, args=args)
            b2 = await p.chromium.launch(headless=True, args=args)
            pa = await (await b1.new_context(viewport={"width": 240, "height": 135})).new_page()
            pb = await (await b2.new_context(viewport={"width": 240, "height": 135})).new_page()

            print("boot A…", flush=True)
            pidA = await boot(pa, "A", SEED(PID_A, "aaaa"))
            assert pidA and pidA.startswith("probea"), f"A failed: {pidA}"
            print("  A live — sim running 14 s…", flush=True)
            await asyncio.sleep(14)

            print("boot B (late)…", flush=True)
            pidB = await boot(pb, "B", SEED(PID_B, "bbbb"))
            assert pidB and pidB.startswith("probeb"), f"B failed: {pidB}"
            print("  B joined; settling 10 s…", flush=True)
            await asyncio.sleep(10)

            ok = {"clock": False, "time_uniform": False, "ghost": False, "web_inst": False, "ink": False}

            print("watching A for the swinging ghost web…", flush=True)
            t0 = time.time()
            saw = None
            while time.time() - t0 < 240:
                sa = await ev(pa, "() => window.__mpProbe", timeout=30, tries=2)
                if sa and sa.get("ghosts"):
                    if any(g["m"] == "swing" and g["a"] for g in sa["ghosts"]):
                        saw = sa
                        break
                await asyncio.sleep(3.0)
            if saw:
                ok["ghost"] = True
                for g in saw["ghosts"]:
                    if g["m"] == "swing":
                        ok["web_inst"] = bool(g["web"])
                        ok["ink"] = bool(g.get("ink") and g["ink"].get("d", 0) > 0)
                print("  at swing:", json.dumps(saw), flush=True)
            else:
                print("  ghost never swung; A tail:", json.dumps(sa), flush=True)

            # clock comparison LAST: the logs have accumulated the whole run
            REDUCE = "() => (window.__mpProbeLog||[]).map(x => [x.at, x.out, x.simT])"
            la = lb = None
            for _ in range(6):
                if la is None: la = await ev(pa, REDUCE, timeout=40, tries=1)
                if lb is None: lb = await ev(pb, REDUCE, timeout=40, tries=1)
                if la is not None and lb is not None: break
                await asyncio.sleep(3)
            if la and lb:
                # match samples by wall clock (Date.now is shared across pages):
                # pairs within 6 s of each other, compare the rendered world
                # clock (out) within 12 s. B joined late: its simT must sit far
                # below the shared room clock — the whole point of the fix.
                pairs = []
                for a in la:
                    for b in lb:
                        if abs(a[0] - b[0]) < 6000:
                            pairs.append((a, b))
                if pairs:
                    diffs = [abs(a[1] - b[1]) for a, b in pairs]
                    best = min(diffs)
                    a, b = pairs[diffs.index(best)]
                    ok["time_uniform"] = best < 12.0 and b[1] > 10 and b[2] < b[1] - 30
                    ok["clock"] = True
                    print(f"  matched {len(pairs)} wall-clock pairs; best |out| delta {best:.2f}s "
                          f"(A out={a[1]:.1f} sim={a[2]:.1f} | B out={b[1]:.1f} sim={b[2]:.1f})", flush=True)
                else:
                    print(f"  no overlapping samples (A {len(la)}, B {len(lb)})", flush=True)
            else:
                print("  logs unreadable", flush=True)

            print("\nRESULT:", json.dumps(ok), flush=True)
            print("PROBE", "PASS" if all(ok.values()) else "FAIL", flush=True)
            await b1.close(); await b2.close()
            return 0 if all(ok.values()) else 1
    finally:
        api.send_signal(signal.SIGTERM)

if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
