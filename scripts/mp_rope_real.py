#!/usr/bin/env python3
"""REAL on-screen rope visibility — single long-lived in-page evaluate
(CDP round-trips stall on unpaused swiftshader pages, so everything runs
in-page): wait for ghost+rope, sweep lens aims, score by rope palette,
capture rope-visible vs rope-hidden real composited frames, diff in-page.
Run against local harness (fixed mod) or deployed (old mod) for A/B."""
import asyncio, base64, json, os, time, urllib.request
from playwright.async_api import async_playwright

BASE = os.environ.get("MP_BASE", "https://prototype-five-pi-32.vercel.app").rstrip("/")
ROOM = f"real-{int(time.time())}"
DECK = [96, 435, 296.5]
SWING_PATCH = open("/tmp/swing_patch.js").read()

INIT = """
HTMLCanvasElement.prototype.getContext = (function(orig){
  return function(type, attrs) {
    if (type === "webgl2" || type === "webgl")
      attrs = Object.assign({}, attrs || {}, { preserveDrawingBuffer: true });
    return orig.call(this, type, attrs);
  };
})(HTMLCanvasElement.prototype.getContext);
"""

MACRO = r"""
async () => {
  const out = { log: [] };
  const log = (m) => { out.log.push(String(m).slice(0, 160)); };
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  try {
    const mp = window.__2d5.mp;
    // 1) wait for ghost + rope
    let gh = null;
    for (let i = 0; i < 30 && !gh; i++) {
      gh = [...mp.ghosts.values()][0] || null;
      if (!gh) await sleep(600);
    }
    if (!gh) return { err: "no ghost", ghosts: mp.ghosts.size };
    out.gh = { gp: [+gh.group.position.x.toFixed(1), +gh.group.position.y.toFixed(1), +gh.group.position.z.toFixed(1)], hasRope: !!gh.rope };
    for (let i = 0; i < 30 && !gh.rope; i++) { await sleep(500); }
    if (!gh.rope) return { err: "no rope yet", ...out };
    const rope = gh.rope.mesh;
    const cnv = document.getElementById('scene') || document.querySelector('canvas');
    const gl = cnv.getContext('webgl2') || cnv.getContext('webgl');
    const W = cnv.width, H = cnv.height;
    out.frame = [W, H];
    const score = () => {
      // center crop only: readPixels has no scaler, so read CW/2 x CH/2 around
      // the middle — 4x fewer pixels than a full-frame scan
      const cw = Math.floor(W / 2), ch = Math.floor(H / 2);
      const ox = Math.floor(W / 4), oy = Math.floor(H / 4);
      const px = new Uint8Array(cw * ch * 4);
      gl.readPixels(ox, oy, cw, ch, gl.RGBA, gl.UNSIGNED_BYTE, px);
      let n = 0;
      for (let i = 0; i < px.length; i += 4) {
        const R = px[i], G = px[i+1], B = px[i+2];
        if (R > 150 && G > 110 && R > B + 20 && G > B + 5 && Math.abs((R - G) - 19) < 45) n++;
      }
      return n;
    };
    const L = window.__2d5.game.lens;
    // 2) coarse sweep (time-boxed: swiftshader pages crawl)
    const T0 = performance.now();
    const cands = [];
    for (const pt of [-0.5, 0.0, 0.5])
      for (const y of [-2.0, -1.5, -1.0, -0.5, 0.0, 0.5, 1.0, 1.5, 2.0])
        cands.push([y, pt]);
    const scored = [];
    for (const [y, pt] of cands) {
      if (performance.now() - T0 > 130000) { log("sweep budget hit"); break; }
      L.reset({ yaw: y, pitch: pt, zoom: 8.5 });
      await sleep(300);
      scored.push([y, pt, score()]);
    }
    scored.sort((a, b) => b[2] - a[2]);
    out.top = scored.slice(0, 10);
    const [yaw0, pitch0] = scored[0];
    // 3) refine around the best
    const fine = [];
    for (const dy of [-0.15, 0, 0.15]) for (const dp of [-0.12, 0, 0.12])
      fine.push([yaw0 + dy, pitch0 + dp]);
    for (const [y, pt] of fine) {
      if (performance.now() - T0 > 170000) { log("refine budget hit"); break; }
      L.reset({ yaw: y, pitch: pt, zoom: 8.5 });
      await sleep(300);
      scored.push([y, pt, score()]);
    }
    scored.sort((a, b) => b[2] - a[2]);
    out.best = scored[0];
    log("best aim " + JSON.stringify(scored[0]));
    // 4) real frame captures at the best aim
    const shoot = async () => {
      await sleep(120);
      return cnv.toDataURL('image/png');
    };
    L.reset({ yaw: scored[0][0], pitch: scored[0][1], zoom: 8.5 });
    await sleep(500);
    out.pngVis = await shoot();
    rope.visible = false;
    await sleep(160);
    out.pngHid = await shoot();
    rope.visible = true;
    await sleep(160);
    out.pngVis2 = await shoot();
    // 5) in-page diff of the real frames
    const diffOf = (d1, d2) => new Promise((done) => {
      const i1 = new Image(), i2 = new Image();
      let k = 0;
      const go = () => {
        if (++k < 2) return;
        const c1 = document.createElement('canvas'); c1.width = W; c1.height = H;
        const c2 = document.createElement('canvas'); c2.width = W; c2.height = H;
        const g1 = c1.getContext('2d'), g2 = c2.getContext('2d');
        g1.drawImage(i1, 0, 0); g2.drawImage(i2, 0, 0);
        const a = g1.getImageData(0, 0, W, H).data, b = g2.getImageData(0, 0, W, H).data;
        let d = 0, mnX = 1e9, mnY = 1e9, mxX = -1, mxY = -1;
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
          const i = (y * W + x) * 4;
          const q = Math.abs(a[i]-b[i]) + Math.abs(a[i+1]-b[i+1]) + Math.abs(a[i+2]-b[i+2]);
          if (q > 30) { d++; if (x<mnX) mnX=x; if (x>mxX) mxX=x; if (y<mnY) mnY=y; if (y>mxY) mxY=y; }
        }
        done({ px: d, bbox: mxX >= 0 ? [mnX, mnY, mxX, mxY] : null });
      };
      i1.onload = go; i2.onload = go; i1.src = d1; i2.src = d2;
    });
    out.diff = await diffOf(out.pngVis, out.pngHid);
    return out;
  } catch (e) {
    return { err: String(e && e.message || e), stack: String(e && e.stack || "").slice(0, 300), ...out };
  }
}"""

def roster():
    try:
        return json.load(urllib.request.urlopen(f"{BASE}/api/mp?room={ROOM}", timeout=10))["players"]
    except Exception:
        return []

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
        except Exception as e:
            print("  b_set fail:", str(e)[:150])
            await page.wait_for_timeout(2000)
    return None

async def join(page, name):
    await b_set(page, "() => { const i = document.querySelector('#mp-name'); i.value = '" + name + "'; i.dispatchEvent(new Event('input', {bubbles:true})); }")
    await b_set(page, "() => { const b = document.querySelector('#mp-join'); b.dispatchEvent(new PointerEvent('pointerdown', {bubbles:true})); b.click(); }")
    for _ in range(20):
        st = await b_set(page, "() => document.querySelector('#mp-status')?.textContent")
        if st and "live" in st:
            return st
        await page.wait_for_timeout(1000)
    return None

async def main():
    async with async_playwright() as p:
        b1 = await p.chromium.launch(headless=True, args=[
            "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
            "--disable-frame-rate-limit"])
        b2 = await p.chromium.launch(headless=True, args=[
            "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
            "--disable-frame-rate-limit"])
        pa = await (await b1.new_context(viewport={"width": 640, "height": 360})).new_page()
        pb = await (await b2.new_context(viewport={"width": 480, "height": 270})).new_page()
        await pa.add_init_script(INIT)
        errs = []
        pa.on("console", lambda m: (m.type == "error") and errs.append("A: " + m.text[:200]))

        print("booting A (watcher on deck)…"); pidA = await boot(pa)
        await b_set(pa, f"() => {{ window.__2d5.game.motor.position.set({DECK[0]}, {DECK[1]}, {DECK[2]}); }}")
        await join(pa, "A"); print("  A ready")
        print("booting B (swinger)…"); pidB = await boot(pb)
        await b_set(pb, SWING_PATCH)
        await join(pb, "B"); print("  B ready")
        for _ in range(30):
            r = [x for x in roster() if x["pid"] == pidB]
            if r and r[0]["s"]["m"] == "swing":
                print("  B swinging per server"); break
            await asyncio.sleep(1.0)
        await asyncio.sleep(2)

        res = await b_set(pa, MACRO, timeout=420, tries=1)
        if res and "err" not in res and "pngVis" in res:
            for key, fn in (("pngVis", "/tmp/real_vis.png"), ("pngHid", "/tmp/real_hid.png"), ("pngVis2", "/tmp/real_vis2.png")):
                if res.get(key):
                    open(fn, "wb").write(base64.b64decode(res[key].split(",", 1)[1]))
                    del res[key]
                    print(f"saved {fn}")
        print("\n=== REAL FRAME ROPE TEST ===")
        print(json.dumps(res, indent=1))
        print("\nconsole errors:", json.dumps(errs[:6]) if errs else "none")
        await b1.close(); await b2.close()

asyncio.run(main())
