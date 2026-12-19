#!/usr/bin/env python3
"""Sync/smoothness probe v3 on the live deployment.

Lessons learned:
  * never lean on page.evaluate against a saturated renderer main thread —
    B's authoritative state comes from the SERVER roster (same data A receives)
  * an UNPAUSED headless page saturates the main thread (swiftshader) so fetch
    continuations stall ~9s — with serialized ping-pong ticks that kills the
    12s presence TTL. Both clients are therefore PAUSED (paused pages answer
    in ~75ms and tick at full 150ms cadence), and B is teleported into place
    instead of dropped — this validates the NETCODE, not the headless renderer.

Phases (sampled on A's rendered ghost, ~120ms cadence):
  1. B idle (paused at deck)      -> ghost nearly still (no extrap drift)
  2. B teleports 30u              -> ghost snaps within ~2s (no city sweep)
  3. B steps 2u x6 every 0.55s    -> ghost tracks within ~1 step (no rubber band)
"""
import asyncio, json, os, time, urllib.request
from playwright.async_api import async_playwright

BASE = os.environ.get("MP_BASE", "https://prototype-five-pi-32.vercel.app").rstrip("/")
ROOM = f"sync-{int(time.time())}"
DECK = [96, 435, 296.5]

def roster():
    try:
        return json.load(urllib.request.urlopen(f"{BASE}/api/mp?room={ROOM}", timeout=10))["players"]
    except Exception:
        return []

def row_of(rows, pid):
    for r in rows:
        if r["pid"] == pid:
            return r
    return None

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
        except Exception:
            await page.wait_for_timeout(2000)
    return None

async def sample(page, n, every_ms=120):
    out = []
    for _ in range(n):
        try:
            d = await asyncio.wait_for(page.evaluate("""() => {
                const g = [...window.__2d5.mp.ghosts.values()][0];
                if (!g) return null;
                return { p: [+g.group.position.x.toFixed(2), +g.group.position.y.toFixed(2), +g.group.position.z.toFixed(2)],
                         mode: g.mode, buf: g.buf.length };
            }"""), timeout=15)
            if d: out.append((time.time(), d))
        except Exception:
            pass
        await page.wait_for_timeout(every_ms)
    return out

async def main():
    async with async_playwright() as p:
        b1 = await p.chromium.launch(headless=True, args=[
            "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
            "--disable-frame-rate-limit"])
        b2 = await p.chromium.launch(headless=True, args=[
            "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
            "--disable-frame-rate-limit"])
        pa = await (await b1.new_context(viewport={"width": 640, "height": 360})).new_page()
        pb = await (await b2.new_context(viewport={"width": 640, "height": 360})).new_page()

        print("booting A (watcher)…"); t0 = time.time()
        pidA = await boot(pa)
        await b_set(pa, "() => { window.__2d5.game.state.paused = true; }")
        print(f"  A pid={pidA} boot {time.time()-t0:.0f}s (paused)")

        print("booting B (mover)…"); t0 = time.time()
        pidB = await boot(pb)
        # pause FIRST (frozen main thread is fast), then teleport into place —
        # an unpaused swiftshader page stalls fetch continuations ~9s and would
        # breach the 12s presence TTL with serialized ticks
        await b_set(pb, "() => { window.__2d5.game.state.paused = true; }")
        await b_set(pb, f"() => {{ window.__2d5.game.motor.position.set({DECK[0]},{DECK[1]},{DECK[2]}); }}")
        settled = None
        for _ in range(40):  # poll the SERVER view of B until its row appears
            await asyncio.sleep(1.0)
            r = row_of(roster(), pidB)
            if r:
                settled = r["s"]["p"]; break
        print(f"  B pid={pidB} boot {time.time()-t0:.0f}s, row (per server): {json.dumps(settled)}")
        await asyncio.sleep(4)

        # PHASE 1: B idle (paused at deck)
        s1 = await sample(pa, 40)
        ps = [d["p"] for _, d in s1]
        med = [sorted(c[i] for c in ps)[len(ps)//2] for i in range(3)] if ps else [0,0,0]
        maxdev = max((max(abs(c[i]-med[i]) for i in range(3)) for c in ps), default=-1)
        st = await b_set(pa, "() => { const s = window.__2d5.mp; return { stats: s.stats, ping: s.ping, rd: s.renderDelay }; }")
        tot = st["stats"]["interp"] + st["stats"]["extrap"]
        ex1 = st["stats"]["extrap"] / tot if tot else 0
        print(f"PHASE1 idle: samples={len(ps)} maxDev={maxdev:.2f}u ping={st['ping']}ms renderDelay={st['rd']}ms extrapShare={ex1:.0%}")
        ok1 = len(ps) >= 20 and maxdev < 0.9

        # PHASE 2: teleport 30u — must snap, not sweep
        t0 = time.time()
        await b_set(pb, f"() => {{ window.__2d5.game.motor.position.set({DECK[0]}, {DECK[1]}, {DECK[2]+30}); }}")
        s2 = await sample(pa, 22)
        reach = None
        for tt, d in s2:
            if abs(d["p"][0]-DECK[0]) < 2.5 and abs(d["p"][2]-(DECK[2]+30)) < 2.5:
                reach = tt - t0; break
        st2 = await b_set(pa, "() => window.__2d5.mp.stats")
        print(f"PHASE2 teleport 30u: arrived {reach if reach is not None else 'NEVER'}s  sjumps={st2['sjumps']}")
        ok2 = reach is not None and reach <= 2.0

        # PHASE 3: steps 2u x6 — must track
        errs = []
        for i in range(1, 7):
            await b_set(pb, f"() => {{ window.__2d5.game.motor.position.set({DECK[0]+2*i}, {DECK[1]}, {DECK[2]+30}); }}")
            await asyncio.sleep(0.55)
            d = await b_set(pa, """() => {
                const g = [...window.__2d5.mp.ghosts.values()][0];
                return g ? [+g.group.position.x.toFixed(1), +g.group.position.y.toFixed(1), +g.group.position.z.toFixed(1)] : null;
            }""", timeout=20, tries=3)
            if d:
                want = [DECK[0]+2*i, DECK[1], DECK[2]+30]
                errs.append(max(abs(a-b) for a, b in zip(d, want)))
        maxErr = max(errs) if errs else -1
        print(f"PHASE3 steps 2u x6: errors={json.dumps(errs)} max={maxErr:.1f}u (render trails ~1 step by design)")
        ok3 = maxErr >= 0 and maxErr < 4.5

        stF = await b_set(pa, "() => { const s = window.__2d5.mp; return { stats: s.stats, ping: s.ping, rd: s.renderDelay }; }")
        print("FINAL stats:", json.dumps(stF))
        print("SYNC PROBE:", "PASS" if (ok1 and ok2 and ok3) else "FAIL", f"(idle={ok1} snap={ok2} track={ok3})")
        await b1.close(); await b2.close()

asyncio.run(main())
