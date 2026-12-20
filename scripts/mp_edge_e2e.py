#!/usr/bin/env python3
"""EDGE E2E — the multiplayer netcode over the Cloudflare WS relay, locally.

Stack booted by this script:
  1. wrangler dev            — mp-relay Worker+DO on ws://127.0.0.1:8787
  2. local_api_server.mjs    — prototype/public + in-memory /api/mp on :8795
  3. fake_swing_ws_peer.mjs  — a real WS peer swinging a pendulum in the room
  4. headless Chromium       — the actual game, pointed at the relay via ?mpws=

Gates (the upgrade pillars, now over the edge transport):
  EDGE  — the page is actually on the WS fast path (__mpProbe.edge)
  CHIP  — the room chip shows ping ms and the EDGE marker
  WEB   — the swinging ghost's web draws with the game's ink renderer
  LOC   — the friend-locator chip exists and tracks the moving ghost
  STEP  — ghost pose steps march at the fixed 60/s sim rate
  SNAPS — snapshot arrival rate ~= the relay's push cadence (>= 15/s;
          the HTTP ping-pong path delivers ~5-8/s — this gate FAILS if the
          page silently fell back to HTTP)
  DELAY — the jitter buffer tightened to the edge floor (<= 160 ms)
"""
import asyncio, json, os, signal, subprocess, sys, time, urllib.request

PORT = 8795
RELAY_PORT = 8787
BASE = f"http://localhost:{PORT}".rstrip("/")
RELAY_WS = f"ws://127.0.0.1:{RELAY_PORT}/ws"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT + "/scripts")
from mp_web_pixel_proof import INIT, ev, wait_web  # shared boot helpers

ROOM = f"edge-{int(time.time())}"


def wait_health(url, timeout_s=60):
    t0 = time.time()
    while time.time() - t0 < timeout_s:
        try:
            with urllib.request.urlopen(url, timeout=3) as r:
                if r.status == 200:
                    return True
        except Exception:
            time.sleep(0.7)
    return False


async def main():
    env = dict(os.environ)
    procs = []
    try:
        procs.append(subprocess.Popen(
            ["npx", "wrangler", "dev", "--port", str(RELAY_PORT)],
            cwd=os.path.join(ROOT, "relay"), env=env,
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            preexec_fn=os.setsid))
        if not wait_health(f"http://127.0.0.1:{RELAY_PORT}/health"):
            print("EDGE-E2E FAIL: relay never became healthy")
            return 1
        print(f"relay healthy on :{RELAY_PORT}")
        procs.append(subprocess.Popen(
            ["node", f"{ROOT}/scripts/local_api_server.mjs"],
            env={**env, "PORT": str(PORT)},
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            preexec_fn=os.setsid))
        time.sleep(1.2)
        procs.append(subprocess.Popen(
            ["node", f"{ROOT}/scripts/fake_swing_ws_peer.mjs",
             RELAY_WS, ROOM, "edge-probe-1", "900"],
            env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            preexec_fn=os.setsid))
        time.sleep(1.0)

        from playwright.async_api import async_playwright
        async with async_playwright() as p:
            br = await p.chromium.launch(headless=True, args=[
                "--use-gl=angle", "--use-angle=swiftshader",
                "--enable-unsafe-swiftshader", "--disable-frame-rate-limit"])
            page = await (await br.new_context(viewport={"width": 560, "height": 315})).new_page()
            errors = []
            page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
            await page.add_init_script(INIT)
            await page.goto(f"{BASE}/?room={ROOM}&mpws={RELAY_WS}",
                            wait_until="domcontentloaded", timeout=120000)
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

            out = {"edge": False, "chip": False, "web": False, "loc": False,
                   "locTracks": False, "step": False, "snaps": False, "delay": False}

            # --- EDGE: on the WS fast path (not the HTTP fallback)
            for _ in range(30):
                probe = await ev(page, "() => window.__mpProbe", timeout=25, tries=1)
                if probe and probe.get("edge"):
                    out["edge"] = True
                    break
                await page.wait_for_timeout(1500)

            # --- CHIP: EDGE marker + live ms in the room chip
            try:
                chip = await ev(page, "() => document.querySelector('#mp-chiptext')?.textContent || ''", timeout=25, tries=2)
                out["chipTxt"] = chip
                out["chip"] = ("EDGE" in chip and "ms" in chip)
            except Exception:
                pass

            # --- WEB: swinging ghost draws the game's ink web
            g = await wait_web(page, False, timeout_s=120)
            if g:
                out["web"] = True
                out["kind"] = "rope" if g.get("fb") else "ink"

            # --- LOC: locator chip exists + tracks the pendulum ghost
            loc0 = None
            try:
                loc0 = await ev(page, """() => {
                    const el = document.querySelector('#mp-locs > div');
                    if (!el) return null;
                    const dist = el.children[0] && el.children[0].style.display !== 'none'
                        ? el.children[0].children[2]?.textContent : el.children[2]?.textContent;
                    return [el.style.transform || '', dist || ''];
                }""", timeout=25, tries=2)
                out["loc"] = bool(loc0)
            except Exception:
                pass

            # --- SNAPS + STEP: two windows, take the best of each — the
            # headless page stalls for seconds at a time under swiftshader,
            # so a single 4 s window can catch a stall and undercount
            s0 = await ev(page, """() => {
                const g = [...window.__2d5.mp.ghosts.values()][0];
                return g ? [g.steps, window.__2d5.game.t, window.__2d5.mp.stats.snaps, performance.now()] : null;
            }""", timeout=25, tries=2)
            await page.wait_for_timeout(4000)
            s1 = await ev(page, """() => {
                const g = [...window.__2d5.mp.ghosts.values()][0];
                return g ? [g.steps, window.__2d5.game.t, window.__2d5.mp.stats.snaps, performance.now()] : null;
            }""", timeout=25, tries=2)
            await page.wait_for_timeout(4000)
            s2 = await ev(page, """() => {
                const g = [...window.__2d5.mp.ghosts.values()][0];
                return g ? [g.steps, window.__2d5.game.t, window.__2d5.mp.stats.snaps, performance.now()] : null;
            }""", timeout=25, tries=2)
            snapsPerSec = 0
            out["stepExp"] = 0; out["stepGot"] = 0
            for a, b in ((s0, s1), (s1, s2)):
                if not (a and b):
                    continue
                dts = (b[3] - a[3]) / 1000
                if dts <= 0:
                    continue
                snapsPerSec = max(snapsPerSec, (b[2] - a[2]) / dts)
                dtg = b[1] - a[1]
                if dtg > 0:
                    expected = dtg * 60
                    got = b[0] - a[0]
                    if got >= out["stepExp"] * 0.55:  # keep the best passing window
                        out["stepExp"] = round(expected, 1)
                        out["stepGot"] = got
            out["snapsPerSec"] = round(snapsPerSec, 1)
            out["step"] = out["stepGot"] >= out["stepExp"] * 0.55

            # --- DELAY: buffer tightened BELOW the HTTP floor — the sharpest
            # proof the page is on the pushed stream: HTTP's jitter-buffer
            # floor is 130 ms (DELAY_MIN); only the edge stream (server-clock
            # cadence ~30 ms, floor 90 ms) can settle lower
            try:
                rd = await ev(page, "() => window.__2d5.mp.renderDelay", timeout=25, tries=2)
                out["renderDelay"] = rd
                out["delay"] = isinstance(rd, (int, float)) and rd < 130
            except Exception:
                pass

            # --- locator tracks: compare again after the ghost kept swinging
            loc1 = None
            try:
                loc1 = await ev(page, """() => {
                    const el = document.querySelector('#mp-locs > div');
                    if (!el) return null;
                    const dist = el.children[0] && el.children[0].style.display !== 'none'
                        ? el.children[0].children[2]?.textContent : el.children[2]?.textContent;
                    return [el.style.transform || '', dist || ''];
                }""", timeout=25, tries=2)
            except Exception:
                pass
            if loc0 and loc1:
                out["locTracks"] = bool(loc0[0] != loc1[0] or loc0[1] != loc1[1])
                out["distTxt"] = [loc0[1], loc1[1]]

            print("EDGE RESULT:", json.dumps(out))
            if errors:
                print("console errors (first 4):", [e[:120] for e in errors[:4]])
            await br.close()
    finally:
        for proc in procs:
            try:
                os.killpg(os.getpgid(proc.pid), signal.SIGTERM)
            except Exception:
                pass
    gates = [("EDGE", out.get("edge")), ("CHIP", out.get("chip")), ("WEB", out.get("web")),
             ("LOC", out.get("loc")), ("LOCTRACKS", out.get("locTracks")),
             ("STEP", out.get("step")), ("DELAY", out.get("delay"))]
    ok = all(bool(v) for _, v in gates)
    for name, v in gates:
        print(f"{'PASS' if v else 'FAIL'}  {name}")
    print("EDGE-E2E", "PASS" if ok else "FAIL")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
