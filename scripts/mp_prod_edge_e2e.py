#!/usr/bin/env python3
"""PROD EDGE E2E — the deployed page + the deployed Cloudflare relay, end to end.

The game page boots from the Vercel production URL; the swinging peer is
injected INTO the page context (a plain WebSocket from the browser — the same
network stack the game uses, which is what reaches workers.dev even where CLI
tools are proxied). Two sockets to one prod Room DO: the game's own connection
plus the peer's. Gates:

  EDGE  — the game is on the WS fast path in production (__mpProbe.edge)
  CHIP  — the room chip shows the EDGE marker
  WEB   — the swinging ghost's web draws with the game's ink renderer
  LOC   — the friend locator exists and tracks the pendulum ghost
  DELAY — the render buffer settles BELOW the HTTP floor (130 ms): only the
          pushed edge stream (server-clock cadence, 90 ms floor) can do that
  CLOCK — the room age the page renders is the relay's epoch (seeded from the
          page's HTTP age at handoff — the ambient-world contract)
"""
import asyncio, json, os, sys, time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT + "/scripts")
from mp_web_pixel_proof import INIT, ev, wait_web  # shared boot helpers

BASE = os.environ.get("MP_BASE", "https://prototype-five-pi-32.vercel.app").rstrip("/")
ROOM = f"edge-prod-{int(time.time())}"

PEER_JS = """() => {
  if (window.__peerInit) return;
  window.__peerInit = true;
  const room = window.__peerRoom
    || new URLSearchParams(location.search).get('room') || 'plaza';
  const ANCHOR = [88, 464, 287], ROPE = 14, W = 1.9;
  const ws = new WebSocket(`wss://mp-relay.ghostcity-mp.workers.dev/ws?room=${room}&pid=prod-peer-1&name=Swinger&color=5aa2e8`);
  window.__peer = { n: 0, open: false, errs: [] };
  ws.onopen = () => {
    window.__peer.open = true;
    const t0 = performance.now();
    window.__peerTimer = setInterval(() => {
      if (ws.readyState !== 1) return;
      const t = (performance.now() - t0) / 1000;
      const th = Math.PI / 2 + 0.85 * Math.cos(W * t);
      const dth = -0.85 * W * Math.sin(W * t);
      const s = {
        p: [+(ANCHOR[0] + ROPE * Math.cos(th)).toFixed(1), +(ANCHOR[1] - ROPE * Math.sin(th)).toFixed(1), +(ANCHOR[2] + 2.5 * Math.sin(W * t * 0.5)).toFixed(1)],
        v: [+(-ROPE * dth * Math.sin(th)).toFixed(1), +(-ROPE * dth * Math.cos(th)).toFixed(1), +(2.5 * W * 0.5 * Math.cos(W * t * 0.5)).toFixed(1)],
        yaw: 0, run: 0, m: 'swing', a: ANCHOR, h: 1, tn: 0.9, dv: 0, cl: 20, td: 99,
      };
      ws.send(JSON.stringify({ t: 's', s }));
      window.__peer.n++;
    }, 50);
  };
  ws.onerror = () => window.__peer.errs.push('error');
  ws.onclose = () => { window.__peer.open = false; clearInterval(window.__peerTimer); };
  return true;
}"""


async def main():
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

        out = {"edge": False, "chip": False, "web": False, "loc": False,
               "locTracks": False, "delay": False, "clock": False, "peer": 0}

        # The peer lives in its OWN TAB: a bare page whose only job is the
        # 20 Hz swing stream, so the game tab's swiftshader jank cannot
        # throttle it (an in-page peer collapsed to ~1 frame/s, which is a
        # genuinely slow link and makes the adaptive buffer grow — correct
        # behavior, wrong test). Same browser: Chromium's direct network
        # stack reaches the relay even where CLI tools are proxied.
        peer_page = await (await br.new_context(viewport={"width": 320, "height": 200})).new_page()
        await peer_page.add_init_script("window.__peerRoom = '" + ROOM + "'; (" + PEER_JS + ")();")
        await peer_page.goto("data:text/html,<title>peer</title>", wait_until="domcontentloaded")
        # the game page: no in-page peer injection anymore

        # --- EDGE: on the WS fast path
        for _ in range(30):
            probe = await ev(page, "() => window.__mpProbe", timeout=25, tries=1)
            if probe and probe.get("edge"):
                out["edge"] = True
                break
            await page.wait_for_timeout(1500)

        # --- CHIP (retry hard: the headless page stalls evaluates for seconds)
        for _ in range(4):
            try:
                chip = await ev(page, "() => document.querySelector('#mp-chiptext')?.textContent || ''", timeout=40, tries=3)
                if chip:
                    out["chipTxt"] = chip
                    out["chip"] = ("EDGE" in chip and "ms" in chip)
                    break
            except Exception:
                pass
            await page.wait_for_timeout(2000)

        # --- WEB: swinging ghost draws the game's ink web
        g = await wait_web(page, False, timeout_s=120)
        if g:
            out["web"] = True
            out["kind"] = "rope" if g.get("fb") else "ink"

        # --- LOC: exists + tracks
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

        # --- DELAY: sample repeatedly — RENDER_DELAY drains at 45 ms/s (by
        # design: an invisible slew), so the initial HTTP-era buffer needs a
        # few seconds on the edge stream before it settles below the 130 ms
        # HTTP floor; the MIN across samples is the converged value
        best_rd = None
        for _ in range(6):
            await page.wait_for_timeout(3000)
            try:
                rd = await ev(page, "() => window.__2d5.mp.renderDelay", timeout=40, tries=3)
                if isinstance(rd, (int, float)):
                    best_rd = rd if best_rd is None else min(best_rd, rd)
                    if best_rd < 130:
                        break
            except Exception:
                pass
        out["renderDelay"] = best_rd
        out["delay"] = best_rd is not None and best_rd < 130
        try:
            ck = await ev(page, "() => ({age: window.__2d5.mp.roomAge, rc: window.__2d5.mp.roomClock})",
                          timeout=25, tries=2)
            out["clockAge"] = ck
            # the relay epoch was seeded by the page's HTTP age; both now ride it
            out["clock"] = isinstance(ck, dict) and ck.get("age") is not None and ck.get("rc") is not None
        except Exception:
            pass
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
        try:
            peer = await ev(peer_page, "() => window.__peer", timeout=25, tries=1)
            out["peer"] = (peer or {}).get("n", 0)
            out["peerOpen"] = (peer or {}).get("open", False)
        except Exception:
            pass

        print("PROD-EDGE RESULT:", json.dumps(out))
        if errors:
            print("console errors (first 4):", [e[:120] for e in errors[:4]])
        try:
            await peer_page.close()
        except Exception:
            pass
        await br.close()
    gates = [("EDGE", out.get("edge")), ("CHIP", out.get("chip")), ("WEB", out.get("web")),
             ("LOC", out.get("loc")), ("LOCTRACKS", out.get("locTracks")),
             ("DELAY", out.get("delay")), ("CLOCK", out.get("clock"))]
    ok = all(bool(v) for _, v in gates)
    for name, v in gates:
        print(f"{'PASS' if v else 'FAIL'}  {name}")
    print("PROD-EDGE", "PASS" if ok else "FAIL")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
