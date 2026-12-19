#!/usr/bin/env python3
"""Pose-pipeline E2E: the remote player's action mode must drive the ghost pose.

Forced on B (paused, motor fields overridden), observed on A's rendered ghost:
  mode passthrough  B action.mode -> server -> A gh.poseMode
  run animation     upperleg_l local quaternion actually moves over ~0.3s
"""
import asyncio, json, math, os, sys, time, urllib.request
from playwright.async_api import async_playwright

BASE = os.environ.get("MP_BASE", "http://localhost:8800").rstrip("/")
ROOM = f"pose-{int(time.time())}"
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
    await page.goto(f"{BASE}/?room={ROOM}", wait_until="domcontentloaded", timeout=240000)
    await page.wait_for_selector("#dawn.ready", state="attached", timeout=300000)
    await page.wait_for_function("() => !!(window.__2d5 && window.__2d5.mp)", polling=2000, timeout=240000)
    return await asyncio.wait_for(page.evaluate("() => window.__2d5.mp.pid"), timeout=30)

async def b_set(page, js, timeout=40, tries=6):
    for _ in range(tries):
        try:
            return await asyncio.wait_for(page.evaluate(js), timeout=timeout)
        except Exception:
            await page.wait_for_timeout(2000)
    return None

async def ghost_state(pa):
    return await b_set(pa, """() => {
        const g = [...window.__2d5.mp.ghosts.values()][0];
        if (!g) return null;
        const b = g.bones.find(x => x.name === "upperleg_l");
        return { poseMode: g.poseMode, runS: +g.runS.toFixed(2),
                 q: b ? [b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w] : null };
    }""", timeout=25, tries=3)

async def main():
    fails, results = [], []
    async with async_playwright() as p:
        b1 = await p.chromium.launch(headless=True, args=[
            "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
            "--disable-frame-rate-limit"])
        b2 = await p.chromium.launch(headless=True, args=[
            "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
            "--disable-frame-rate-limit"])
        pa = await (await b1.new_context(viewport={"width": 640, "height": 360})).new_page()
        pb = await (await b2.new_context(viewport={"width": 640, "height": 360})).new_page()
        print("booting A (watcher)…", flush=True); t0 = time.time()
        pidA = await boot(pa)
        await b_set(pa, "() => { window.__2d5.game.state.paused = true; }")
        print(f"  A pid={pidA} {time.time()-t0:.0f}s", flush=True)
        print("booting B (poser)…", flush=True); t0 = time.time()
        pidB = await boot(pb)
        await b_set(pb, "() => { window.__2d5.game.state.paused = true; }")
        await b_set(pb, f"() => {{ window.__2d5.game.motor.position.set({DECK[0]}, {DECK[1]}, {DECK[2]}); }}")
        for _ in range(40):
            await asyncio.sleep(1)
            if row_of(roster(), pidB):
                break
        print(f"  B pid={pidB} {time.time()-t0:.0f}s", flush=True)
        await asyncio.sleep(3)
        g0 = await ghost_state(pa)
        if not g0:
            print("FAIL: ghost never spawned on A"); sys.exit(1)

        def set_mode(mode, run=0, vy=0, anchor=False):
            a = f"window.__2d5.game.motor.action.anchor = {{ x: {DECK[0]}, y: {DECK[1]}, z: {DECK[2]} }};" if anchor \
                else "window.__2d5.game.motor.action.anchor = null;"
            return ("() => { const m = window.__2d5.game.motor;"
                    f" m.action.mode = {mode!r}; {a} m.runSpeed = {run}; m.velocity.y = {vy};"
                    " return m.action.mode; }")

        cases = [
            ("ground-run", set_mode("ground", run=8), "ground"),
            ("swing",      set_mode("swing", anchor=True), "swing"),
            ("vault",      set_mode("vault"), "vault"),
            ("wall",       set_mode("wall"), "wall"),
            ("land",       set_mode("land"), "land"),
            ("air-leap",   set_mode("air", vy=6), "air"),
            ("dive",       set_mode("dive"), "dive"),
        ]
        for label, setter, want in cases:
            await b_set(pb, setter)
            got = None
            for _ in range(10):
                await asyncio.sleep(0.5)
                g = await ghost_state(pa)
                if g and g["poseMode"] == want:
                    got = want
                    break
            if got != want:
                fails.append(f"{label}: poseMode never reached {want!r} (last={g and g['poseMode']!r})")
            results.append((label, want, g and g["poseMode"], g and g["runS"]))
            print(f"  {label:12s} -> poseMode={g and g['poseMode']!r} runS={g and g['runS']}", flush=True)
            if label == "ground-run":
                q1 = await ghost_state(pa)
                await asyncio.sleep(0.35)
                q2 = await ghost_state(pa)
                if q1 and q2 and q1["q"] and q2["q"]:
                    dot = sum(a * b for a, b in zip(q1["q"], q2["q"]))
                    ang = 2 * math.acos(max(-1, min(1, abs(dot))))
                    moved = ang > 0.03
                    results.append(("run-leg-motion", "moving", moved, f"{math.degrees(ang):.1f}deg"))
                    print(f"  leg motion over 0.35s: {math.degrees(ang):.1f} deg (moving={moved})", flush=True)
                    if not moved:
                        fails.append(f"run cycle not animating the leg ({math.degrees(ang):.1f} deg)")
                else:
                    fails.append("could not sample upperleg_l quaternions")

        await b1.close(); await b2.close()
    print("POSE PIPELINE:", "PASS" if not fails else "FAIL")
    for f in fails:
        print("  -", f)
    sys.exit(1 if fails else 0)

asyncio.run(main())
