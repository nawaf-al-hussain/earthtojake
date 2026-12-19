#!/usr/bin/env python3
"""DECISIVE projection test (paused watcher): clone the engine camera
(fov 44, near .097, far 7800, reversed depth) and render rope visible vs
hidden at CLOSE (9u) and FAR (65u) range, plus an ortho control at the same
vantages. pixelDiff>0 means the rope drew. Settles 'sub-pixel thin' vs
'perspective path kills the ribbon'."""
import asyncio, base64, json, os, time, urllib.request
from playwright.async_api import async_playwright

BASE = os.environ.get("MP_BASE", "https://prototype-five-pi-32.vercel.app").rstrip("/")
ROOM = f"persp2-{int(time.time())}"
SWING_PATCH = open("/tmp/swing_patch.js").read()

PROJ = r"""
async () => {
  try {
    const gh = [...window.__2d5.mp.ghosts.values()][0];
    if (!gh || !gh.rope) return { err: "no rope", hasGh: !!gh, sa: gh ? gh.sa?.mode : null };
    const T = window.__2d5.three, eng = window.__2d5.engine;
    const rope = gh.rope.mesh;
    const W = 480, H = 270;
    const out = {};
    out.ropeState = {
      visible: rope.visible, parent: rope.parent?.name ?? "?", inScene: rope.visible !== undefined,
      matType: rope.material?.type, name: rope.name,
      posLen: gh.rope.pos.array.length, posVer: gh.rope.pos.version,
    };
    const anchor = gh.sa.anchor || { x: gh.group.position.x, y: gh.group.position.y + 10, z: gh.group.position.z };
    const gp = gh.group.position;
    const mid = { x: (gp.x + anchor.x) / 2, y: (gp.y + anchor.y) / 2, z: (gp.z + anchor.z) / 2 };
    const perp = { x: -Math.sin(Math.PI / 7), y: 0, z: Math.cos(Math.PI / 7) };
    const engC = eng.camera;
    out.camParams = { fov: engC.fov, near: engC.near, far: engC.far };
    const shoot = (cam) => {
      eng.scene.updateMatrixWorld(true);
      const rt = new T.RT(W, H);
      eng.renderer.setRenderTarget(rt);
      eng.renderer.render(eng.scene, cam);
      eng.renderer.setRenderTarget(null);
      const buf = new Uint8Array(W * H * 4);
      eng.renderer.readRenderTargetPixels(rt, 0, 0, W, H, buf);
      rt.dispose?.();
      return buf;
    };
    const diff = (a, b) => {
      let d = 0, mx = 0;
      let minX = 1e9, minY = 1e9, maxX = -1, maxY = -1;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4;
        const q = Math.abs(a[i]-b[i]) + Math.abs(a[i+1]-b[i+1]) + Math.abs(a[i+2]-b[i+2]);
        if (q > 24) { d++; if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
        if (q > mx) mx = q;
      }
      return { px: d, maxDelta: mx, bbox: maxX >= 0 ? [minX, minY, maxX, maxY] : null };
    };
    // freeze mp streaming for stable diffs
    const realUpdate = gh.act.update;
    gh.act.update = () => {};
    const run = (dist, aspect) => {
      const cam = new (engC.constructor)(engC.fov, W / H, engC.near, engC.far);
      cam.position.set(mid.x + perp.x * dist, mid.y + dist * 0.12 + 2, mid.z + perp.z * dist);
      cam.lookAt(mid.x, mid.y, mid.z);
      cam.updateMatrixWorld(true);
      cam.updateProjectionMatrix();
      const vis = shoot(cam);
      rope.visible = false;
      const hid = shoot(cam);
      rope.visible = true;
      const res = { dist, diff: diff(vis, hid) };
      const dcVis = { calls: eng.renderer.info.render.calls, tris: eng.renderer.info.render.triangles };
      eng.scene.updateMatrixWorld(true);
      const rt = new T.RT(W, H); eng.renderer.setRenderTarget(rt);
      eng.renderer.render(eng.scene, cam); eng.renderer.setRenderTarget(null); rt.dispose?.();
      res.callsWithRope = eng.renderer.info.render.calls;
      res.callsDelta = res.callsWithRope - dcVis.calls;
      res.pngVis = (() => { /* placeholder, filled below */ })();
      return res;
    };
    const snap = (cam) => {
      eng.scene.updateMatrixWorld(true);
      const rt = new T.RT(W, H);
      eng.renderer.setRenderTarget(rt);
      eng.renderer.render(eng.scene, cam);
      eng.renderer.setRenderTarget(null);
      const buf = new Uint8Array(W * H * 4);
      eng.renderer.readRenderTargetPixels(rt, 0, 0, W, H, buf);
      rt.dispose?.();
      return buf;
    };
    const pngOf = (buf) => {
      const raw = new Uint8Array(W * H * 4);
      for (let y = 0; y < H; y++) raw.set(buf.slice(((H - 1 - y) * W) * 4, ((H - y) * W) * 4), y * W * 4);
      const rows = [];
      for (let y = 0; y < H; y++) { const line = new Uint8Array(W * 4 + 1); line[0] = 0; line.set(raw.slice(y * W * 4, (y + 1) * W * 4), 1); rows.push(line); }
      const joined = new Uint8Array(rows.reduce((s, l) => s + l.length, 0));
      let o = 0; for (const l of rows) { joined.set(l, o); o += l.length; }
      const crcT = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcT[n] = c >>> 0; }
      const crc32 = (b2) => { let c = 0xffffffff; for (let i = 0; i < b2.length; i++) c = crcT[(c ^ b2[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
      const chunk = (type, data) => { const outB = new Uint8Array(12 + data.length); const dv = new DataView(outB.buffer); dv.setUint32(0, data.length); for (let i = 0; i < 4; i++) outB[4+i] = type.charCodeAt(i); outB.set(data, 8); dv.setUint32(8+data.length, crc32(outB.slice(4, 8+data.length))); return outB; };
      const ihdr = new Uint8Array(13); const dv2 = new DataView(ihdr.buffer);
      dv2.setUint32(0, W); dv2.setUint32(4, H); ihdr[8] = 8; ihdr[9] = 6;
      const defl = (data) => { const n = data.length; const o2 = new Uint8Array(5 * Math.ceil(n / 65535) + 6 + n); let p = 0; o2[p++] = 0x78; o2[p++] = 0x01; let i = 0; while (i < n) { const take = Math.min(65535, n - i); const last = i + take >= n; o2[p++] = last ? 1 : 0; o2[p++] = take & 255; o2[p++] = take >> 8; o2[p++] = (~take >> 8) & 255; p += take; i += take; } let a = 1, b3 = 0; for (let k = 0; k < n; k++) { a = (a + data[k]) % 65521; b3 = (b3 + a) % 65521; } const adler = ((b3 << 16) | a) >>> 0; o2[p++] = (adler >>> 24) & 255; o2[p++] = (adler >>> 16) & 255; o2[p++] = (adler >>> 8) & 255; o2[p++] = adler & 255; return o2.subarray(0, p); };
      const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", defl(joined)), chunk("IEND", new Uint8Array(0))];
      const total = parts.reduce((s, c) => s + c.length, 0);
      const outB = new Uint8Array(total); let off = 0; for (const c of parts) { outB.set(c, off); off += c.length; }
      let bin = ""; for (let i = 0; i < outB.length; i += 0x8000) bin += String.fromCharCode.apply(null, outB.subarray(i, i + 0x8000));
      return "data:image/png;base64," + btoa(bin);
    };
    const doTest = (dist) => {
      const cam = new (engC.constructor)(engC.fov, W / H, engC.near, engC.far);
      cam.position.set(mid.x + perp.x * dist, mid.y + dist * 0.12 + 2, mid.z + perp.z * dist);
      cam.lookAt(mid.x, mid.y, mid.z);
      cam.updateMatrixWorld(true); cam.updateProjectionMatrix();
      const vis = snap(cam);
      rope.visible = false;
      const hid = snap(cam);
      rope.visible = true;
      const r = { dist, persp: diff(vis, hid) };
      if (dist === 9) out._bufClose = vis; else out._bufFar = vis;
      // ortho control at the same vantage
      const hw = dist * Math.tan(engC.fov * Math.PI / 360) * 1.2;
      const oc = new T.Ortho(-hw, hw, hw * H / W, -hw * H / W, engC.near, engC.far);
      oc.position.copy(cam.position); oc.lookAt(mid.x, mid.y, mid.z);
      oc.updateMatrixWorld(true); oc.updateProjectionMatrix();
      const ovis = snap(oc);
      rope.visible = false;
      const ohid = snap(oc);
      rope.visible = true;
      r.ortho = { px: diff(ovis, ohid).px, maxDelta: diff(ovis, ohid).maxDelta, bbox: diff(ovis, ohid).bbox };
      return r;
    };
    out.close = doTest(9);
    out.far = doTest(65);
    // raw RGBA buffers (base64) for Python-side tonemapping — the RT is
    // linear pre-composite, so exposure+gamma must be applied to see it
    const b64 = (buf) => {
      let bin = ""; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
      return "data:raw;base64," + btoa(bin);
    };
    out.rawClose = b64(out._bufClose); out.rawFar = b64(out._bufFar);
    gh.act.update = realUpdate;
    return out;
  } catch (e) { return { err: String(e && e.message || e), stack: String(e && e.stack || "").slice(0, 400) }; }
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
        pa = await (await b1.new_context(viewport={"width": 480, "height": 270})).new_page()
        pb = await (await b2.new_context(viewport={"width": 480, "height": 270})).new_page()
        errs = []
        pa.on("console", lambda m: (m.type == "error") and errs.append("A: " + m.text[:200]))

        print("booting A (watcher, paused)…"); pidA = await boot(pa)
        await b_set(pa, "() => { window.__2d5.game.state.paused = true; }")
        await join(pa, "A"); print("  A ready")
        print("booting B (swinger)…"); pidB = await boot(pb)
        await b_set(pb, "() => { window.__2d5.game.state.paused = true; }")
        await b_set(pb, SWING_PATCH)
        await join(pb, "B"); print("  B ready")
        for _ in range(30):
            r = [x for x in roster() if x["pid"] == pidB]
            if r and r[0]["s"]["m"] == "swing":
                print("  B swinging per server"); break
            await asyncio.sleep(1.0)
        await asyncio.sleep(3)

        res = await b_set(pa, PROJ, timeout=180, tries=3)
        import base64 as _b64
        for key, fn in (("rawClose", "/tmp/fix_close.raw"), ("rawFar", "/tmp/fix_far.raw")):
            if res and res.get(key):
                open(fn, "wb").write(_b64.b64decode(res[key].split(",", 1)[1]))
                del res[key]
                print(f"saved {fn}")
        print("\n=== PROJECTION MATRIX TEST ===")
        print(json.dumps(res, indent=1))
        print("\nconsole errors:", json.dumps(errs[:8], indent=1) if errs else "none")
        await b1.close(); await b2.close()

asyncio.run(main())
