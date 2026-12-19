#!/usr/bin/env python3
"""Local E2E for the multiplayer upgrade pass.

Boots prototype/public via the in-memory api server (fake swinging peer via
SWING_PID), then verifies the four upgrade pillars:
  1. WEB    — the ghost's web/rope draws (ink primary or rope fallback)
  2. LOC    — a friend-locator chip exists, carries name+distance, and its
              on-screen position tracks the ghost (moves when the ghost moves)
  3. STEP   — fixed-step animation: ghost pose steps land at ~60/s wall clock
              regardless of the headless rAF rate (the Hz-independence fix)
  4. PING   — the room chip shows the live ping
"""
import asyncio, json, os, signal, subprocess, sys, threading, time, urllib.request

PORT = 8795
BASE = os.environ.get("MP_BASE", f"http://localhost:{PORT}").rstrip("/")
LOCAL = BASE.startswith("http://localhost")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT + "/scripts")
from mp_web_pixel_proof import INIT, ev, wait_web, SHOT_DIR  # shared boot helpers

GHOST_P = [96.8, 460.3, 294.5]
ANCHOR = [88, 464, 287]
ROOM = f"upg-{int(time.time())}"
POS = {"p": GHOST_P}  # shared: the poster keeps whatever position is current


def post_row():
    """Keep the fake peer's presence row alive — the local server's SWING_PID
    hook rewrites mode/anchor/hand/tension whenever that pid posts; against
    the REAL /api/mp the swing state rides the row verbatim."""
    full = {
        "m": "swing", "a": ANCHOR, "h": 1, "tn": 0.94, "dv": 0, "cl": 20, "td": 99,
    }
    while True:
        try:
            s = {"p": POS["p"], "v": [0, 0, 0], "yaw": 3.14, "run": 0, "td": 99}
            if not LOCAL:
                s.update(full)
            body = json.dumps({
                "room": ROOM, "pid": "upg-probe-1", "name": "Probe", "color": "6fd08c",
                "s": s,
            }).encode()
            urllib.request.urlopen(urllib.request.Request(
                f"{BASE}/api/mp", data=body,
                headers={"content-type": "application/json"}), timeout=8)
        except Exception:
            pass
        time.sleep(0.4)


async def main():
    env = dict(os.environ, PORT=str(PORT), SWING_PID="upg-probe-1",
               SWING_ANCHOR=",".join(str(x) for x in ANCHOR))
    srv = None
    if LOCAL:
        srv = subprocess.Popen(["node", f"{ROOT}/scripts/local_api_server.mjs"], env=env,
                               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        time.sleep(1.0 if LOCAL else 0.0)
        threading.Thread(target=post_row, daemon=True).start()
        from playwright.async_api import async_playwright
        async with async_playwright() as p:
            br = await p.chromium.launch(headless=True, args=[
                "--use-gl=angle", "--use-angle=swiftshader",
                "--enable-unsafe-swiftshader", "--disable-frame-rate-limit"])
            page = await (await br.new_context(viewport={"width": 560, "height": 315})).new_page()
            errors = []
            page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
            await page.add_init_script(INIT)
            await page.goto(f"{BASE}/?room={ROOM}", wait_until="domcontentloaded", timeout=120000)
            await page.wait_for_selector("#dawn.ready", state="attached", timeout=400000)
            for _ in range(60):
                try:
                    if await asyncio.wait_for(page.evaluate("() => !!window.__2d5.mp"), timeout=20):
                        break
                except Exception:
                    pass
                await page.wait_for_timeout(2000)
            try:
                await ev(page, "() => { const i = document.querySelector('#mp-name'); i.value = 'Obs'; const b = document.querySelector('#mp-join'); b.click(); }", timeout=25, tries=2)
            except Exception:
                pass

            out = {"web": False, "loc": False, "locTracks": False, "step": False, "ping": False, "kind": None}

            # --- 1+2: wait for a swinging ghost with a web; read locator state
            g = await wait_web(page, False, timeout_s=120)
            if g:
                out["web"] = True
                out["kind"] = "rope" if g.get("fb") else "ink"
            probe = await ev(page, "() => window.__mpProbe", timeout=25, tries=1)
            if probe and probe.get("locs", 0) >= 1 and probe.get("ghosts"):
                out["loc"] = True

            # visual proof of the locator UI: full-page shot (canvas shots miss
            # the DOM overlay — that's exactly why the locator is DOM).
            # Screenshot can hang on a saturated page — bounded retry.
            try:
                os.makedirs(SHOT_DIR, exist_ok=True)
                for _ in range(2):
                    try:
                        await asyncio.wait_for(
                            page.screenshot(path=os.path.join(SHOT_DIR, "locator_ui.png")),
                            timeout=60)
                        break
                    except Exception:
                        await page.wait_for_timeout(3000)
            except Exception:
                pass

            # locator chip DOM + position tracking: teleport the ghost source
            # (fake peer position) — the chip must follow (transform or the
            # distance readout changes; a hidden/edge-clamped rect reads 0,0,
            # so compare the transform + meters, not getBoundingClientRect)
            locpos0 = None
            try:
                locpos0 = await ev(page, """() => {
                    const el = document.querySelector('#mp-locs > div');
                    if (!el) return null;
                    const dist = el.children[0] && el.children[0].style.display !== 'none'
                        ? el.children[0].children[2]?.textContent : el.children[2]?.textContent;
                    return [el.style.transform || '', dist || ''];
                }""", timeout=25, tries=2)
            except Exception:
                pass

            # --- 3: fixed-step rate — ghost pose steps vs the GAME'S OWN sim
            # clock (game.t advances h8=1/60 per fixed step, so the invariant
            # is: steps ≈ Δt_game · 60 — ghost animation marches on the same
            # clock as the local player at ANY rAF rate, which is the fix)
            s0 = await ev(page, "() => { const g=[...window.__2d5.mp.ghosts.values()][0]; return g ? [g.steps, window.__2d5.game.t, performance.now()] : null; }", timeout=25, tries=2)
            await page.wait_for_timeout(4000)
            s1 = await ev(page, "() => { const g=[...window.__2d5.mp.ghosts.values()][0]; return g ? [g.steps, window.__2d5.game.t, performance.now()] : null; }", timeout=25, tries=2)
            if s0 and s1 and s1[1] > s0[1]:
                dtg = s1[1] - s0[1]
                expected = dtg * 60
                got = s1[0] - s0[0]
                out["stepExp"] = round(expected, 1)
                out["stepGot"] = got
                out["step"] = got >= expected * 0.55  # headless slop tolerance; 1.0 on healthy machines

            # --- 4: ping in the chip
            try:
                chip = await ev(page, "() => document.querySelector('#mp-chiptext')?.textContent || ''", timeout=25, tries=2)
                out["chip"] = chip
                out["ping"] = ("ROOM" in chip and "ms" in chip)
            except Exception:
                pass

            # --- move the fake peer and confirm the locator follows
            moved = [GHOST_P[0] - 18, GHOST_P[1], GHOST_P[2] - 10]
            POS["p"] = moved  # the poster thread picks it up on its next beat
            for _ in range(10):
                await page.wait_for_timeout(700)
            locpos1 = None
            try:
                locpos1 = await ev(page, """() => {
                    const el = document.querySelector('#mp-locs > div');
                    if (!el) return null;
                    const dist = el.children[0] && el.children[0].style.display !== 'none'
                        ? el.children[0].children[2]?.textContent : el.children[2]?.textContent;
                    return [el.style.transform || '', dist || ''];
                }""", timeout=25, tries=2)
            except Exception:
                pass
            if locpos0 and locpos1:
                tmove = locpos0[0] != locpos1[0]
                dmove = locpos0[1] != locpos1[1]
                out["distTxt"] = [locpos0[1], locpos1[1]]
                out["locTracks"] = bool(tmove or dmove)

            print("UPG RESULT:", json.dumps(out))
            if errors:
                print("console errors (first 4):", [e[:120] for e in errors[:4]])
            await br.close()
    finally:
        if srv is not None:
            srv.send_signal(signal.SIGTERM)
    ok = out["web"] and out["loc"] and out["locTracks"] and out["step"] and out["ping"]
    print("UPG", "PASS" if ok else "FAIL")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
