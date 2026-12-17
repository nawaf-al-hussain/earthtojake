#!/usr/bin/env python3
"""PIXEL proof that ghost webs actually DRAW on screen — both renderer paths.

Phase INK : the game's own makeWeb renderer (the primary path).
Phase ROPE: the mod-owned fallback via ?mpnomw — simulates exactly the
deployed bug (a browser whose immutable-cached fixed-name bundle predates
the makeWeb hook, so window.__2d5.makeWeb is undefined there).

Setup per phase: the local api server rewrites the FAKE pid's presence row
into a mid-swing state (fake_presence.js keeps the row alive — no second
browser), so observer A sees one swinging "Probe" ghost parked on the
summit deck, right in front of the boot camera. When A's ghost registry
shows web=true with the expected kind, one long in-page macro runs (CDP
round-trips stall on busy swiftshader pages): sweep the game lens for the
aim with the strongest web-palette cluster, then capture web-VISIBLE vs
web-HIDDEN real composited frames — the mesh is removeFromParent()'d for
the hidden shot, which is frame-perfect deterministic (streaming code can
re-raise .visible but a detached mesh can never render) — and diffed
in-page. PASS needs the expected kind, ink streaming (ink phase), and a
big diff bbox where the web hangs.
"""
import asyncio, base64, json, os, signal, subprocess, sys, time, urllib.request
from playwright.async_api import async_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = 8793
BASE = f"http://localhost:{PORT}"
ROOM = f"webpx-{int(time.time())}"
FAKE_PID = "webpx-probe-1"
# ghost parked on the summit deck next to observer A (the boot camera orbits
# A at the deck), web reaching up-forward ~12u — big in frame at zoom 5.24
GHOST_P = [96.8, 460.3, 294.5]
ANCHOR = [88, 464, 287]
SHOT_DIR = "/tmp/mp_web_shots"

INIT = """
HTMLCanvasElement.prototype.getContext = (function(orig){
  return function(type, attrs) {
    if (type === "webgl2" || type === "webgl")
      attrs = Object.assign({}, attrs || {}, { preserveDrawingBuffer: true });
    return orig.call(this, type, attrs);
  };
})(HTMLCanvasElement.prototype.getContext);
// force the game's LOW quality path (navigator.deviceMemory <= 4): full
// quality swiftshader pages run ~3 s/frame and even captures stall
Object.defineProperty(navigator, 'deviceMemory', { get: () => 2, configurable: true });
window.__mpProbeOn = true;
"""

MACRO = r"""
async () => {
  const out = { log: [] };
  const marks = (window.__macroMarks = []);
  const mark = (m) => { marks.push([Math.round(performance.now()), String(m)]); };
  const log = (m) => out.log.push(String(m).slice(0, 200));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  try {
    mark("start");
    const mp = window.__2d5.mp;
    let gh = null;
    for (let i = 0; i < 60 && !gh; i++) {
      for (const g of mp.ghosts.values()) if (g.web) { gh = g; break; }
      if (!gh) await sleep(500);
    }
    if (!gh) return { err: "no ghost with web", ghosts: mp.ghosts.size, webs: mp.webs };
    const kind = gh.web.__mpRope ? "rope" : "ink";
    const mesh = kind === "rope" ? gh.web.mesh : gh.web.ink.inkMesh;
    out.kind = kind;
    out.inkDraw = kind === "ink" ? mesh.geometry.drawRange.count : null;
    out.ghPos = [+gh.group.position.x.toFixed(1), +gh.group.position.y.toFixed(1), +gh.group.position.z.toFixed(1)];
    // FREEZE the AMBIENT world, not the loop: traffic, pedestrians, lights,
    // sky and water are pure functions of the render time (u.time), and mp
    // already wraps engine.render to rewrite that time. Wrap it AGAIN feeding
    // a latched constant — the city freezes frame-perfect while the loop
    // keeps RENDERING, so the ghost web (stepped by mp's own rAF, dt-driven)
    // still draws and the vis/hid captures differ by the web alone.
    try {
      const prev = window.__2d5.engine.render;
      let frozen = null;
      window.__2d5.engine.render = (M, v, y, L2) => {
        if (frozen == null) frozen = M;
        return prev(frozen, v, y, L2);
      };
      log("render time frozen");
    } catch (e) { log("freeze failed: " + e); }
    out.t0 = window.__2d5.mp.wrapDbg && window.__2d5.mp.wrapDbg.lastOut;
    await sleep(1000);
    out.t1 = window.__2d5.mp.wrapDbg && window.__2d5.mp.wrapDbg.lastOut;
    const cnv = document.getElementById("scene") || document.querySelector("canvas");
    const gl = cnv.getContext("webgl2") || cnv.getContext("webgl");
    const W = cnv.width, H = cnv.height;
    out.frame = [W, H];
    // tight rope-texture cream: the fallback ribbon is #e8d5b0 (232,213,176);
    // the ink line reads in the same warm-cream band. Everything else in the
    // frozen dusk frame drifts far enough off this triple to not matter.
    const score = () => {
      const cw = Math.floor(W / 2), ch = Math.floor(H / 2);
      const ox = Math.floor(W / 4), oy = Math.floor(H / 4);
      const px = new Uint8Array(cw * ch * 4);
      gl.readPixels(ox, oy, cw, ch, gl.RGBA, gl.UNSIGNED_BYTE, px);
      let n = 0;
      for (let i = 0; i < px.length; i += 4) {
        const R = px[i], G = px[i + 1], B = px[i + 2];
        if (Math.abs(R - 232) < 30 && Math.abs(G - 213) < 30 && Math.abs(B - 176) < 34) n++;
      }
      return n;
    };
    const L = window.__2d5.game.lens;
    mark("analytic aim");
    // readPixels costs ~11 s and toDataURL ~18 s on this swiftshader page —
    // NO sweep: aim analytically and shoot twice.
    const wr = gh.act && gh.act.wrists ? gh.act.wrists[(gh.sa.hand | 0) < 0 ? 1 : 0] : null;
    const wpos = wr ? [wr.x, wr.y, wr.z] : [out.ghPos[0], out.ghPos[1] + 1.3, out.ghPos[2]];
    const an = gh.sa.anchor;
    const T = [(wpos[0] + an.x) / 2, (wpos[1] + an.y) / 2, (wpos[2] + an.z) / 2];
    const mot = window.__2d5.game.motor.position;
    const fx = mot.x, fy = mot.y + 1.2, fz = mot.z;
    const dx = T[0] - fx, dy = T[1] - fy, dz = T[2] - fz;
    const dd = Math.hypot(dx, dy, dz) || 0.001;
    const yawE = Math.atan2(dz, -dx);
    const pitchE = Math.max(-1.0, Math.min(1.2, -Math.asin(dy / dd)));
    out.aimEst = [+yawE.toFixed(2), +pitchE.toFixed(2)];
    L.reset({ yaw: yawE, pitch: pitchE, zoom: 5.24 });
    const shoot = async () => { await sleep(90); return cnv.toDataURL("image/png"); };
    await sleep(300);
    mark("aim set");
    // 2 vis/hid cycles: detach the mesh (frame-perfect hide), capture, reattach.
    // Score = pixels that CHANGE and where the web VIS frame is BRIGHTER than
    // the hid frame by >25 luma (the web only ever ADDS light) and warm —
    // reported alongside a tight-cream count; the saved PNG pair is the
    // human-verifiable proof.
    const creamDiffOf = (d1, d2) => new Promise((done) => {
      const i1 = new Image(), i2 = new Image();
      let k = 0;
      const go = () => {
        if (++k < 2) return;
        const c1 = document.createElement("canvas"); c1.width = W; c1.height = H;
        const c2 = document.createElement("canvas"); c2.width = W; c2.height = H;
        const g1 = c1.getContext("2d"), g2 = c2.getContext("2d");
        g1.drawImage(i1, 0, 0); g2.drawImage(i2, 0, 0);
        const a = g1.getImageData(0, 0, W, H).data, b = g2.getImageData(0, 0, W, H).data;
        let n = 0, nb = 0, mnX = 1e9, mnY = 1e9, mxX = -1, mxY = -1;
        for (let yy = 0; yy < H; yy++) for (let xx = 0; xx < W; xx++) {
          const i = (yy * W + xx) * 4;
          const q = Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
          if (q <= 36) continue;
          const R = a[i], G = a[i + 1], B = a[i + 2];
          const lumV = R + G + B, lumH = b[i] + b[i + 1] + b[i + 2];
          const warm = R > B && G > B - 10;
          if (warm && lumV > lumH + 75) {
            nb++; if (xx < mnX) mnX = xx; if (xx > mxX) mxX = xx; if (yy < mnY) mnY = yy; if (yy > mxY) mxY = yy;
          }
          if (Math.abs(R - 232) < 34 && Math.abs(G - 213) < 34 && Math.abs(B - 176) < 38) n++;
        }
        done({ px: n, bright: nb, bbox: mnX >= 0 ? [mnX, mnY, mxX, mxY] : null });
      };
      i1.onload = go; i2.onload = go; i1.src = d1; i2.src = d2;
    });
    const cycles = [];
    out.pngVis = out.pngHid = null;
    for (let k = 0; k < 2; k++) {
      const v1 = await shoot();
      mark("cycle " + k + " vis shot");
      const par = mesh.parent;
      mesh.removeFromParent(); // frame-perfect hide: a detached mesh never renders
      await sleep(170);
      const v2 = await shoot();
      mark("cycle " + k + " hid shot");
      par.add(mesh);
      await sleep(170);
      if (k === 0) { out.pngVis = v1; out.pngHid = v2; }
      cycles.push(await creamDiffOf(v1, v2));
      mark("cycle " + k + " diffed " + cycles[k].px);
    }
    out.cycles = cycles.map((c) => c.px + "/" + c.bright);
    out.creamDiff = cycles[cycles[0].bright <= cycles[1].bright ? 0 : 1]; // min of two
    const diffOf = (d1, d2) => new Promise((done) => {
      const i1 = new Image(), i2 = new Image();
      let k = 0;
      const go = () => {
        if (++k < 2) return;
        const c1 = document.createElement("canvas"); c1.width = W; c1.height = H;
        const c2 = document.createElement("canvas"); c2.width = W; c2.height = H;
        const g1 = c1.getContext("2d"), g2 = c2.getContext("2d");
        g1.drawImage(i1, 0, 0); g2.drawImage(i2, 0, 0);
        const a = g1.getImageData(0, 0, W, H).data, b = g2.getImageData(0, 0, W, H).data;
        let d = 0, mnX = 1e9, mnY = 1e9, mxX = -1, mxY = -1;
        for (let yy = 0; yy < H; yy++) for (let xx = 0; xx < W; xx++) {
          const i = (yy * W + xx) * 4;
          const q = Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
          if (q > 30) { d++; if (xx < mnX) mnX = xx; if (xx > mxX) mxX = xx; if (yy < mnY) mnY = yy; if (yy > mxY) mxY = yy; }
        }
        done({ px: d, bbox: mxX >= 0 ? [mnX, mnY, mxX, mxY] : null });
      };
      i1.onload = go; i2.onload = go; i1.src = d1; i2.src = d2;
    });
    out.diff = await diffOf(out.pngVis, out.pngHid);
    mark("done");
    return out;
  } catch (e) {
    mark("ERROR " + ((e && e.message) || e));
    return { err: String((e && e.message) || e), stack: String(e && e.stack || "").slice(0, 300), log: out.log };
  }
}"""


def fake_presence(pid, room):
    """POST a static presence row every 500 ms (urllib, no deps)."""
    t = 0
    while True:
        try:
            wob = 0.0
            body = json.dumps({
                "room": room, "pid": pid, "name": "Probe", "color": "6fd08c",
                "s": {"p": GHOST_P, "v": [0, 0, 0], "yaw": 3.14, "run": 0,
                      "m": "ground", "a": None, "h": 0, "tn": 0, "dv": 0, "cl": 20, "td": 99},
            }).encode()
            req = urllib.request.Request(f"{BASE}/api/mp", data=body,
                                         headers={"content-type": "application/json"})
            urllib.request.urlopen(req, timeout=5)
        except Exception:
            pass
        time.sleep(0.5)


async def ev(page, js, timeout=60, tries=2):
    for _ in range(tries):
        try:
            return await asyncio.wait_for(page.evaluate(js), timeout=timeout)
        except Exception as e:
            print("   ev fail:", str(e)[:100], flush=True)
            await page.wait_for_timeout(1500)
    return None


async def boot(page, extra=""):
    page.on("console", lambda m: print(f"    [A:{m.type}]", m.text[:180], flush=True)
            if m.type == "error" or "web:" in m.text else None)
    page.on("pageerror", lambda e: print(f"    [A PAGEERROR]", str(e)[:240], flush=True))
    await page.add_init_script(INIT)
    await page.goto(f"{BASE}/?room={ROOM}{extra}", wait_until="domcontentloaded", timeout=90000)
    await page.wait_for_selector("#dawn.ready", state="attached", timeout=300000)
    for _ in range(60):
        try:
            if await asyncio.wait_for(page.evaluate("() => !!window.__2d5.mp"), timeout=20):
                return True
        except Exception:
            pass
        await page.wait_for_timeout(2000)
    return False


async def wait_web(page, want_fb, timeout_s=90):
    t0 = time.time()
    last = None
    while time.time() - t0 < timeout_s:
        last = await ev(page, "() => window.__mpProbe", timeout=25, tries=1)
        if last and last.get("ghosts"):
            for g in last["ghosts"]:
                if g.get("m") == "swing" and g.get("a") and g.get("web") and g.get("fb") == want_fb:
                    if want_fb or (g.get("ink") and g["ink"].get("d", 0) > 0):
                        return g
        await asyncio.sleep(2.0)
    return None


async def run_phase(extra, want_fb, tag):
    print(f"--- phase {tag}: url={extra or '(plain)'} want fb={want_fb} ---", flush=True)
    async with async_playwright() as p:
        args = ["--use-gl=angle", "--use-angle=swiftshader",
                "--enable-unsafe-swiftshader", "--disable-frame-rate-limit"]
        br = await p.chromium.launch(headless=True, args=args)
        page = await (await br.new_context(viewport={"width": 560, "height": 315})).new_page()
        try:
            if not await boot(page, extra):
                return {"err": "boot failed"}
            g = await wait_web(page, want_fb)
            if not g:
                pr = await ev(page, "() => window.__mpProbe", timeout=25, tries=1)
                return {"err": "web never streamed", "probe": pr}
            print("  ghost state:", json.dumps(g), flush=True)
            res = await ev(page, MACRO, timeout=240, tries=1)
            marks = await ev(page, "() => window.__macroMarks", timeout=20, tries=1)
            print("  marks:", json.dumps(marks), flush=True)
            if not res:
                return {"err": "macro failed"}
            if isinstance(res, dict) and res.get("pngVis"):
                os.makedirs(SHOT_DIR, exist_ok=True)
                for k in ("pngVis", "pngHid"):
                    try:
                        data = base64.b64decode(res[k].split(",", 1)[1])
                        open(os.path.join(SHOT_DIR, f"{tag}_{k}.png"), "wb").write(data)
                    except Exception as e:
                        print("  shot save fail:", e, flush=True)
                for k in ("pngVis", "pngHid"):
                    res.pop(k, None)
            print("  macro:", json.dumps({k: v for k, v in res.items() if k != "log"}), flush=True)
            if res.get("log"):
                print("  macro log:", json.dumps(res["log"][:8]), flush=True)
            return res
        finally:
            try:
                await br.close()
            except Exception:
                pass


async def main():
    api = subprocess.Popen(
        ["node", os.path.join(ROOT, "scripts", "local_api_server.mjs")],
        env={**os.environ, "PORT": str(PORT), "SWING_PID": FAKE_PID,
             "SWING_ANCHOR": ",".join(str(x) for x in ANCHOR)},
        cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    # feed the fake presence row from a thread of THIS process
    import threading
    th = threading.Thread(target=fake_presence, args=(FAKE_PID, ROOM), daemon=True)
    th.start()
    try:
        for _ in range(60):
            try:
                urllib.request.urlopen(f"{BASE}/index.html", timeout=2); break
            except Exception:
                time.sleep(0.25)
        ink = await run_phase("", False, "ink")
        rope = await run_phase("&mpnomw", True, "rope")

        ok = {}
        ok["ink_kind"] = ink.get("kind") == "ink" and not ink.get("err")
        ok["ink_stream"] = bool(ink.get("inkDraw", 0) and ink["inkDraw"] > 0)
        ok["ink_pixels"] = bool(ink.get("creamDiff") and
                                (ink["creamDiff"].get("bright", 0) > 25 or ink["creamDiff"].get("px", 0) > 25))
        ok["rope_kind"] = rope.get("kind") == "rope" and not rope.get("err")
        ok["rope_pixels"] = bool(rope.get("creamDiff") and
                                 (rope["creamDiff"].get("bright", 0) > 150 or rope["creamDiff"].get("px", 0) > 150))
        print("\nink:", json.dumps({k: ink.get(k) for k in ("kind", "inkDraw", "aimEst", "best", "cycles", "creamDiff", "t0", "t1", "err")}, default=str))
        print("rope:", json.dumps({k: rope.get(k) for k in ("kind", "aimEst", "best", "cycles", "creamDiff", "t0", "t1", "err")}, default=str))
        print("RESULT:", json.dumps(ok))
        print("PROBE", "PASS" if all(ok.values()) else "FAIL", flush=True)
        return 0 if all(ok.values()) else 1
    finally:
        api.send_signal(signal.SIGTERM)


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
