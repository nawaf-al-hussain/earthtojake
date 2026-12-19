#!/usr/bin/env python3
"""Swing chop probe — quantifies the ghost's swing smoothness on the observer.

Runs ONE observer page (unpaused, low quality) against a swinging fake peer
(fake_swing_peer.mjs, real-client cadence with production jitter profile) and
collects the ghost's rendered position PER RENDERED FRAME inside the page.
Metrics:
  * jerk ratio  p95(|Δd|)/median(|d|)  — chop signature: spikes of
    stall→snap-back push it >>3; a smooth arc keeps it ≲2
  * arc error   |dist(pos, anchor) − rope| — the ghost must stay ON the arc
  * extrap share — frames the render clock spent beyond the newest snapshot
"""
import asyncio, json, os, statistics, subprocess, sys, time, signal

PORT = 8798
BASE = f"http://localhost:{PORT}"
ROOM = f"chop-{int(time.time())}"
PEER_PID = "chop-peer-1"
ANCHOR = [88, 464, 287]
ROPE = 3.6
WINDOW_S = 12.0

def peer_proc():
    return subprocess.Popen(
        ["node", os.path.join(os.path.dirname(os.path.abspath(__file__)), "fake_swing_peer.mjs"),
         BASE, ROOM, PEER_PID, "1"],
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

async def boot(page):
    await page.goto(f"{BASE}/?room={ROOM}", wait_until="domcontentloaded", timeout=120000)
    await page.wait_for_selector("#dawn.ready", state="attached", timeout=400000)
    for _ in range(90):
        try:
            if await asyncio.wait_for(page.evaluate("() => !!window.__2d5.mp"), timeout=20):
                pid = await page.evaluate("() => window.__2d5.mp.pid")
                return pid
        except Exception:
            pass
        await page.wait_for_timeout(2000)
    return None

INSTALL = """
() => {
  window.__chop = [];
  const push = (t) => {
    const mp = window.__2d5 && window.__2d5.mp;
    if (mp) {
      const g = [...mp.ghosts.values()][0];
      if (g && g.group) window.__chop.push([
        t, +g.group.position.x.toFixed(3), +g.group.position.y.toFixed(3),
        +g.group.position.z.toFixed(3), g.sa.mode, g.acc || 0]);
    }
    requestAnimationFrame(push);
  };
  requestAnimationFrame(push);
  return true;
}
"""

def metrics(samples):
    pts = [(s[1], s[2], s[3]) for s in samples]
    modes = [s[4] for s in samples]
    ds = []
    for i in range(len(pts) - 1):
        d = (pts[i+1][0]-pts[i][0])**2 + (pts[i+1][1]-pts[i][1])**2 + (pts[i+1][2]-pts[i][2])**2
        ds.append(d ** 0.5)
    jerks = []
    for i in range(len(ds) - 1):
        jerks.append(abs(ds[i+1] - ds[i]))
    arc = [abs(((p[0]-ANCHOR[0])**2 + (p[1]-ANCHOR[1])**2 + (p[2]-ANCHOR[2])**2) ** 0.5 - ROPE) for p in pts]
    swing = sum(1 for m in modes if m == "swing") / max(1, len(modes))
    med = statistics.median(ds) if ds else 0
    j95 = sorted(jerks)[int(len(jerks)*0.95)-1] if jerks else 0
    return {
        "frames": len(samples),
        "stepMed": round(med, 3),
        "jerkP95": round(j95, 3),
        "jerkRatio": round(j95 / med, 2) if med > 1e-6 else -1,
        "arcErrMax": round(max(arc), 3),
        "arcErrMed": round(statistics.median(arc), 3),
        "swingShare": round(swing, 2),
    }

async def main():
    peer = peer_proc()
    srv = subprocess.Popen(
        ["node", os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
                              "scripts", "local_api_server.mjs")],
        env=dict(os.environ, PORT=str(PORT)),
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        time.sleep(1.5)  # server bind
        time.sleep(2.5)  # let the swing history build up before A boots
        from playwright.async_api import async_playwright
        async with async_playwright() as p:
            br = await p.chromium.launch(headless=True, args=[
                "--use-gl=angle", "--use-angle=swiftshader",
                "--enable-unsafe-swiftshader", "--disable-frame-rate-limit"])
            page = await (await br.new_context(viewport={"width": 560, "height": 315})).new_page()
            await page.add_init_script("""
              Object.defineProperty(navigator, 'deviceMemory', { get: () => 2, configurable: true });
              try { localStorage.setItem('mp-name', 'A'); } catch {}
            """)
            pidA = await boot(page)
            print(f"A pid={pidA}")
            # wait for the ghost + swing mode
            for _ in range(60):
                try:
                    d = await asyncio.wait_for(page.evaluate("""() => {
                        const g = [...window.__2d5.mp.ghosts.values()][0];
                        return g ? { m: g.sa.mode, buf: g.buf.length } : null;
                    }"""), timeout=15)
                    if d and d["m"] == "swing" and d["buf"] >= 3: break
                except Exception: pass
                await page.wait_for_timeout(1500)
            await page.evaluate(INSTALL)
            n0 = 0
            await asyncio.sleep(WINDOW_S)
            raw = await page.evaluate("""() => {
                const c = window.__chop.splice(0);
                const mp = window.__2d5.mp;
                return { frames: c, stats: mp.stats, ping: mp.ping, rd: mp.renderDelay };
            }""")
            m = metrics(raw["frames"])
            st = raw["stats"]
            tot = st["interp"] + st["extrap"]
            ex = st["extrap"] / tot if tot else 0
            print(f"ping={raw['ping']}ms renderDelay={raw['rd']}ms interpShare={1-ex:.0%}")
            print("CHOP METRICS:", json.dumps(m))
            print(f"raw: jerkP95={m['jerkP95']} stepMed={m['stepMed']} arcErr(med/max)={m['arcErrMed']}/{m['arcErrMax']}")
            verdict = (m["frames"] > 80 and m["jerkRatio"] < 3.5 and m["arcErrMax"] < 2.5)
            print("CHOP PROBE:", "PASS" if verdict else "FAIL")
            await br.close()
            return 0 if verdict else 1
    finally:
        peer.send_signal(signal.SIGTERM)
        srv.terminate()

sys.exit(asyncio.run(main()))
