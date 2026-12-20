#!/usr/bin/env python3
"""Perspective-camera rope test (paused watcher): clone the engine camera's
parameters (fov/near/far/reversed depth), aim from a clear vantage, and
full-frame diff rope visible vs hidden. Saves PNGs. This isolates whether
the perspective+reversed-depth main path kills the ribbon (ortho worked)."""
import asyncio, base64, json, os, time, urllib.request, zlib
from playwright.async_api import async_playwright

BASE = os.environ.get("MP_BASE", "https://prototype-five-pi-32.vercel.app").rstrip("/")
ROOM = f"persp-{int(time.time())}"
SWING_PATCH = open("/tmp/swing_patch.js").read()

PERSP = r"""
async () => {
  try {
    const gh = [...window.__2d5.mp.ghosts.values()][0];
    if (!gh || !gh.rope) return { err: "no rope" };
    const T = window.__2d5.three, eng = window.__2d5.engine;
    const rope = gh.rope.mesh, group = gh.group;
    const W = 480, H = 270;
    const out = {};
    const anchor = gh.sa.anchor || { x: group.position.x, y: group.position.y + 10, z: group.position.z };
    const gp = group.position;
    const mid = { x: (gp.x + anchor.x) / 2, y: (gp.y + anchor.y) / 2, z: (gp.z + anchor.z) / 2 };
    // perspective camera with the ENGINE camera's parameters
    const cam = new T.Plane ? new (eng.camera.constructor)(eng.camera.fov, W / H, eng.camera.near, eng.camera.far) : null;
    // place perpendicular to the swing plane (swing dir ~ azim pi/7 => perp ~ (-sin, 0, cos))
    const perp = { x: -Math.sin(Math.PI / 7), y: 0, z: Math.cos(Math.PI / 7) };
    cam.position.set(mid.x + perp.x * 22, mid.y + 2, mid.z + perp.z * 22);
    cam.lookAt(mid.x, mid.y, mid.z);
    cam.updateMatrixWorld(true);
    out.camPos = [+cam.position.x.toFixed(1), +cam.position.y.toFixed(1), +cam.position.z.toFixed(1)];
    out.camNear = cam.near; out.camFar = cam.far; out.camFov = cam.fov;
    out.engineNear = eng.camera.near; out.engineFar = eng.camera.far; out.engineFov = eng.camera.fov;
    const shoot = () => {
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
      let d = 0;
      for (let i = 0; i < a.length; i += 4) {
        const x = Math.abs(a[i]-b[i]) + Math.abs(a[i+1]-b[i+1]) + Math.abs(a[i+2]-b[i+2]);
        if (x > 24) d++;
      }
      return d;
    };
    // freeze mp streaming for stable diffs
    const realUpdate = gh.act.update;
    gh.act.update = () => {};
    const vis = shoot();
    rope.visible = false;
    const hid = shoot();
    rope.visible = true;
    gh.act.update = realUpdate;
    out.pixelDiff = diff(vis, hid);
    // save PNGs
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
      const defl = (data) => { const n = data.length; const o2 = new Uint8Array(5 * Math.ceil(n / 65535) + 6 + n); let p = 0; o2[p++] = 0x78; o2[p++] = 0x01; let i = 0; while (i < n) { const take = Math.min(65535, n - i); const last = i + take >= n; o2[p++] = last ? 1 : 0; o2[p++] = take & 255; o2[p++] = take >> 8; o2[p++] = ~take & 255; o2[p++] = (~take >> 8) & 255; o2.set(data.subarray(i, i + take), p); p += take; i += take; } let a = 1, b3 = 0; for (let k = 0; k < n; k++) { a = (a + data[k]) % 65521; b3 = (b3 + a) % 65521; } const adler = ((b3 << 16) | a) >>> 0; o2[p++] = (adler >>> 24) & 255; o2[p++] = (adler >>> 16) & 255; o2[p++] = (adler >>> 8) & 255; o2[p++] = adler & 255; return o2.subarray(0, p); };
      const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", defl(joined)), chunk("IEND", new Uint8Array(0))];
      const total = parts.reduce((s, c) => s + c.length, 0);
      const outB = new Uint8Array(total); let off = 0; for (const c of parts) { outB.set(c, off); off += c.length; }
      let bin = ""; for (let i = 0; i < outB.length; i += 0x8000) bin += String.fromCharCode.apply(null, outB.subarray(i, i + 0x8000));
      return "data:image/png;base64," + btoa(bin);
    };
    out.pngVis = pngOf(vis);
    out.pngHid = pngOf(hid);
    return out;
  } catch (e) { return { err: String(e && e.message || e), stack: String(e && e.stack || "").slice(0, 300) }; }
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

        res = await b_set(pa, PERSP, timeout=150, tries=3)
        if res and "pngVis" in res:
            open("/tmp/persp_vis.png", "wb").write(base64.b64decode(res["pngVis"].split(",", 1)[1]))
            open("/tmp/persp_hid.png", "wb").write(base64.b64decode(res["pngHid"].split(",", 1)[1]))
            del res["pngVis"]; del res["pngHid"]
            print("saved /tmp/persp_vis.png /tmp/persp_hid.png")
        print("\n=== PERSPECTIVE CAMERA TEST ===")
        print(json.dumps(res, indent=1))
        print("\nconsole errors:", json.dumps(errs[:8], indent=1) if errs else "none")
        await b1.close(); await b2.close()

asyncio.run(main())
