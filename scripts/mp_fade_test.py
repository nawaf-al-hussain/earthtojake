#!/usr/bin/env python3
"""Join/leave polish probe: ghost POP-in on spawn, SHRINK-out on despawn.

One real browser client (paused — fast main thread) + one fake HTTP peer
("fadeC") whose lifecycle we control exactly:
  PHASE 1  start the fake peer  -> A's ghost must ease in (scale != 1 caught)
  PHASE 2  stop the fake peer   -> 12 s TTL, ghost shrinks out and despawns
"""
import asyncio, json, os, threading, time, urllib.request
from playwright.async_api import async_playwright

BASE = os.environ.get("MP_BASE", "https://prototype-five-pi-32.vercel.app").rstrip("/")
ROOM = f"fade-{int(time.time())}"

def post(pid):
    body = json.dumps({"room": ROOM, "pid": pid, "name": "Poppy", "color": "6fd08c",
        "s": {"p": [200, 435, 300], "v": [0, 0, 0], "yaw": 0.5, "run": 0, "m": "ground"}}).encode()
    req = urllib.request.Request(f"{BASE}/api/mp", data=body, headers={"content-type": "application/json"})
    return json.load(urllib.request.urlopen(req, timeout=15))

async def main():
    errs = []
    async with async_playwright() as p:
        b = await p.chromium.launch(headless=True, args=[
            "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
            "--disable-frame-rate-limit"])
        pg = await (await b.new_context(viewport={"width": 640, "height": 360})).new_page()
        pg.on("pageerror", lambda e: errs.append(str(e)[:150]))
        await pg.goto(f"{BASE}/?room={ROOM}", wait_until="domcontentloaded", timeout=60000)
        await pg.wait_for_selector("#dawn.ready", state="attached", timeout=240000)
        for _ in range(60):
            try:
                if await asyncio.wait_for(pg.evaluate("() => !!window.__2d5.mp"), timeout=20):
                    break
            except Exception:
                pass
            await pg.wait_for_timeout(2000)
        await pg.evaluate("() => { window.__2d5.game.state.paused = true; }")
        await asyncio.sleep(2)

        # PHASE 1 — spawn pop: the poller starts AFTER sampling is armed, so the
        # whole ease-out-back curve (0 → overshoot ~1.1 → 1) is observable
        run = [True]
        def poller():
            while run[0]:
                try: post("fadeC")
                except Exception: pass
                time.sleep(0.2)
        th = threading.Thread(target=poller, daemon=True); th.start()
        samples, seen_pop = [], False
        for _ in range(60):
            try:
                d = await asyncio.wait_for(pg.evaluate("""() => {
                    const g = [...window.__2d5.mp.ghosts.values()][0];
                    return { n: window.__2d5.mp.ghosts.size, s: g ? +g.group.scale.x.toFixed(3) : null,
                             spawns: window.__2d5.mp.stats.spawns };
                }"""), timeout=15)
            except Exception:
                d = None
            if d and d["s"] is not None:
                samples.append(d["s"])
                if abs(d["s"] - 1) > 0.01: seen_pop = True
                if d["s"] == 1 and d["n"] == 1: break  # pop completed
            await pg.wait_for_timeout(60)
        spawns = await pg.evaluate("() => window.__2d5.mp.stats.spawns")
        print(f"PHASE1 spawn pop: spawns={spawns} popSeen={seen_pop} firstScale={samples[0] if samples else None} samples={len(samples)}")
        ok1 = spawns >= 1 and seen_pop

        # PHASE 2 — leave shrink: peer stops, row expires at 12 s, ghost shrinks
        run[0] = False
        t0 = time.time(); gone = False; leave_seen = False; leaves = 0
        for _ in range(140):
            try:
                d = await asyncio.wait_for(pg.evaluate("""() => {
                    const g = [...window.__2d5.mp.ghosts.values()][0];
                    return { n: window.__2d5.mp.ghosts.size, s: g ? +g.group.scale.x.toFixed(3) : null,
                             leaves: window.__2d5.mp.stats.leaves };
                }"""), timeout=15)
            except Exception:
                d = None
            if d:
                leaves = d["leaves"]
                if d["s"] is not None and d["s"] < 0.98: leave_seen = True
                if d["n"] == 0 and d["leaves"] >= 1:
                    gone = True; break
            await pg.wait_for_timeout(150)
        dt = time.time() - t0
        print(f"PHASE2 leave shrink: gone={gone} in {dt:.1f}s leaves={leaves} shrinkSeen={leave_seen}")
        ok2 = gone and leaves >= 1

        print(f"pageerrors: {errs}")
        print("FADE TEST:", "PASS" if (ok1 and ok2 and not errs) else "FAIL", f"(pop={ok1} leave={ok2})")
        await b.close()

asyncio.run(main())
