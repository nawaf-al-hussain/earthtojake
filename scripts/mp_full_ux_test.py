#!/usr/bin/env python3
"""Full-room UX probe (local shim, memory store — hermetic): 12 fake peers
keep a room busy, a real browser client must show the FULL chip while
spectating all 12 ghosts; when the peers stop, the client is admitted and the
fake ghosts shrink away.
"""
import asyncio, json, os, subprocess, threading, time, urllib.request
from playwright.async_api import async_playwright

REPO = os.environ.get("REPO", "/home/z/my-project/work/repo-earthtojake")
PORT = 8822
BASE = f"http://127.0.0.1:{PORT}"
ROOM = f"fullx-{int(time.time())}"
N = 12

def post(pid):
    body = json.dumps({"room": ROOM, "pid": pid, "name": pid, "color": "ffb547",
        "s": {"p": [50 + (ord(pid[-1]) - 48) * 3, 435, 300], "v": [0, 0, 0], "yaw": 1, "run": 0, "m": "ground"}}).encode()
    req = urllib.request.Request(f"{BASE}/api/mp", data=body, headers={"content-type": "application/json"})
    return json.load(urllib.request.urlopen(req, timeout=15))

def main():
    env = {k: v for k, v in os.environ.items() if k != "DATABASE_URL"}  # memory store
    srv = subprocess.Popen(
        ["node", f"{REPO}/prototype/tools/mp_local_server.js", f"{REPO}/prototype/public"],
        env={**env, "MP_PORT": str(PORT)},
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(1.5)

    flags = {f"fullP{i}": [True] for i in range(N)}
    def poller(pid):
        while flags[pid][0]:
            try: post(pid)
            except Exception: pass
            time.sleep(0.6)
    for pid in flags:
        threading.Thread(target=poller, args=(pid,), daemon=True).start()
    time.sleep(2)
    sanity = post("probeX")
    print(f"sanity (pure HTTP): full={sanity.get('full')}")

    async def run():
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

            full_seen = spectated = False
            for _ in range(25):
                d = await pg.evaluate("""() => ({
                    chip: document.getElementById('mp-chiptext').textContent,
                    ghosts: window.__2d5.mp.ghosts.size,
                    fulls: window.__2d5.mp.stats.fulls })""")
                if "FULL" in d["chip"]: full_seen = True
                if d["ghosts"] >= N: spectated = True
                if full_seen and spectated: break
                await pg.wait_for_timeout(1000)
            print(f"PHASE1 full UX: chip_full={full_seen} spectating12={spectated} stats={d}")
            ok1 = full_seen and spectated

            for pid in flags: flags[pid][0] = False  # peers leave -> slots free
            recovered = empty = False
            for _ in range(50):
                d = await pg.evaluate("""() => ({
                    chip: document.getElementById('mp-chiptext').textContent,
                    ghosts: window.__2d5.mp.ghosts.size,
                    leaves: window.__2d5.mp.stats.leaves,
                    fulls: window.__2d5.mp.stats.fulls })""")
                # the full chip reads "· FULL (12/12) — watching"; the room name
                # can itself contain "FULL", so match the distinctive marker
                if "ROOFMATE" in d["chip"] and "(12/12)" not in d["chip"]: recovered = True
                if d["ghosts"] == 0 and d["leaves"] >= N:
                    empty = True; break
                await pg.wait_for_timeout(1000)
            print(f"PHASE2 recovery: admitted={recovered} ghosts_gone={empty} stats={d}")
            ok2 = recovered and empty

            print(f"pageerrors: {errs}")
            print("FULL-UX TEST:", "PASS" if (ok1 and ok2 and not errs) else "FAIL", f"(full={ok1} recover={ok2})")
            await b.close()

    try:
        asyncio.run(run())
    finally:
        srv.terminate()

main()
