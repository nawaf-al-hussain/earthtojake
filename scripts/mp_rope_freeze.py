#!/usr/bin/env python3
"""DEFINITIVE rope render test on a PAUSED watcher (synchronous, deterministic):
render engine.scene+engine.camera to RTs and diff:
  RT1 = as-is (rope under ghost group)
  RT2 = rope hidden
  RT3 = rope attached at scene root (world transform kept)
Diffs tell exactly what the rope contributes in each placement.
Full frames dumped as PNGs for visual inspection."""
import asyncio, base64, json, os, struct, time, urllib.request, zlib
from playwright.async_api import async_playwright

BASE = os.environ.get("MP_BASE", "https://prototype-five-pi-32.vercel.app").rstrip("/")
ROOM = f"frz-{int(time.time())}"
SWING_PATCH = open("/tmp/swing_patch.js").read()

FULL_RENDER = r"""
() => {
  try {
    const gh = [...window.__2d5.mp.ghosts.values()][0];
    if (!gh || !gh.rope) return { err: "no rope" };
    const T = window.__2d5.three, eng = window.__2d5.engine;
    const W = 480, H = 270;
    const rope = gh.rope.mesh;
    const grab = () => {
      const rt = new T.RT(W, H);
      eng.renderer.setRenderTarget(rt);
      eng.renderer.render(eng.scene, eng.camera);
      eng.renderer.setRenderTarget(null);
      const buf = new Uint8Array(W * H * 4);
      eng.renderer.readRenderTargetPixels(rt, 0, 0, W, H, buf);
      rt.dispose?.();
      return buf;
    };
    eng.scene.updateMatrixWorld(true);
    const r1 = grab();                    // rope under group (as-is)
    rope.visible = false;
    const r2 = grab();                    // rope hidden
    rope.visible = true;
    eng.scene.attach(rope);               // rope to scene root, world kept
    eng.scene.updateMatrixWorld(true);
    const r3 = grab();                    // rope at root
    gh.group.add(rope);                   // restore
    eng.scene.updateMatrixWorld(true);
    // diffs
    let d12 = 0, d32 = 0, d13 = 0;
    for (let i = 0; i < r1.length; i += 4) {
      const a = Math.abs(r1[i]-r2[i]) + Math.abs(r1[i+1]-r2[i+1]) + Math.abs(r1[i+2]-r2[i+2]);
      const b = Math.abs(r3[i]-r2[i]) + Math.abs(r3[i+1]-r2[i+1]) + Math.abs(r3[i+2]-r2[i+2]);
      const c = Math.abs(r1[i]-r3[i]) + Math.abs(r1[i+1]-r3[i+1]) + Math.abs(r1[i+2]-r3[i+2]);
      if (a > 24) d12++;
      if (b > 24) d32++;
      if (c > 24) d13++;
    }
    // rope state for context
    const pos = gh.rope.pos.array;
    let ymin = 1e9, ymax = -1e9;
    for (let i = 0; i < pos.length; i += 3) { if (pos[i+1] < ymin) ymin = pos[i+1]; if (pos[i+1] > ymax) ymax = pos[i+1]; }
    return {
      d12_groupVsHidden: d12, d32_rootVsHidden: d32, d13_groupVsRoot: d13,
      ropeLocalY: [+ymin.toFixed(2), +ymax.toFixed(2)],
      camPos: [+eng.camera.position.x.toFixed(1), +eng.camera.position.y.toFixed(1), +eng.camera.position.z.toFixed(1)],
      groupPos: [+gh.group.position.x.toFixed(1), +gh.group.position.y.toFixed(1), +gh.group.position.z.toFixed(1)],
      pitch: window.__2d5.game.lens.pitch, yaw: window.__2d5.game.lens.yaw,
    };
  } catch (e) { return { err: String(e && e.message || e), stack: String(e && e.stack || "").slice(0, 300) }; }
}"""

# full frame dump (separate pass so the JSON stays small)
DUMP = r"""
(which) => {
  try {
    const gh = [...window.__2d5.mp.ghosts.values()][0];
    const T = window.__2d5.three, eng = window.__2d5.engine;
    const W = 480, H = 270;
    const rope = gh.rope.mesh;
    eng.scene.updateMatrixWorld(true);
    if (which === 1) { /* as-is */ }
    if (which === 2) rope.visible = false;
    if (which === 3) eng.scene.attach(rope);
    const rt = new T.RT(W, H);
    eng.renderer.setRenderTarget(rt);
    eng.renderer.render(eng.scene, eng.camera);
    eng.renderer.setRenderTarget(null);
    const buf = new Uint8Array(W * H * 4);
    eng.renderer.readRenderTargetPixels(rt, 0, 0, W, H, buf);
    rt.dispose?.();
    if (which === 2) rope.visible = true;
    if (which === 3) { gh.group.add(rope); eng.scene.updateMatrixWorld(true); }
    // flip Y (GL origin bottom-left) and encode PNG
    const rows = [];
    for (let y = H - 1; y >= 0; y--) rows.push(buf.slice(y * W * 4, (y + 1) * W * 4));
    const raw = new Uint8Array(W * H * 4);
    rows.forEach((r, i) => raw.set(r, i * W * 4));
    // minimal PNG encoder
    const idat = [];
    for (let y = 0; y < H; y++) {
      const row = raw.slice(y * W * 4, (y + 1) * W * 4);
      const line = new Uint8Array(W * 4 + 1);
      line[0] = 0;
      line.set(row, 1);
      idat.push(line);
    }
    const joined = (() => { const t = new Uint8Array(idat.reduce((s, l) => s + l.length, 0)); let o = 0; for (const l of idat) { t.set(l, o); o += l.length; } return t; })();
    const crcTable = [];
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcTable[n] = c >>> 0; }
    const crc32 = (buf) => { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
    const chunk = (type, data) => {
      const out = new Uint8Array(12 + data.length);
      const dv = new DataView(out.buffer);
      dv.setUint32(0, data.length);
      for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
      out.set(data, 8);
      dv.setUint32(8 + data.length, crc32(out.slice(4, 8 + data.length)));
      return out;
    };
    const ihdr = new Uint8Array(13);
    const dv2 = new DataView(ihdr.buffer);
    dv2.setUint32(0, W); dv2.setUint32(4, H);
    ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
    const png = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlibDeflate(joined)), chunk("IEND", new Uint8Array(0))];
    const total = png.reduce((s, c) => s + c.length, 0);
    const outB = new Uint8Array(total);
    let off = 0;
    for (const c of png) { outB.set(c, off); off += c.length; }
    let bin = "";
    for (let i = 0; i < outB.length; i += 0x8000) bin += String.fromCharCode.apply(null, outB.subarray(i, i + 0x8000));
    return "data:image/png;base64," + btoa(bin);
  } catch (e) { return "ERR:" + (e && e.message || e); }
}
function zlibDeflate(data) {
  // stored (uncompressed) deflate blocks — valid zlib via pako-free path
  const n = data.length;
  const out = new Uint8Array(5 * Math.ceil(n / 65535) + 2 + n + 4);
  let o = 0;
  out[o++] = 0x78; out[o++] = 0x01;
  let i = 0;
  while (i < n) {
    const take = Math.min(65535, n - i);
    const last = i + take >= n;
    out[o++] = last ? 1 : 0;
    out[o++] = take & 255; out[o++] = take >> 8;
    out[o++] = ~take & 255; out[o++] = (~take >> 8) & 255;
    out.set(data.subarray(i, i + take), o); o += take;
    i += take;
  }
  const adler = (() => { let a = 1, b = 0; for (let k = 0; k < n; k++) { a = (a + data[k]) % 65521; b = (b + a) % 65521; } return ((b << 16) | a) >>> 0; })();
  out[o++] = (adler >>> 24) & 255; out[o++] = (adler >>> 16) & 255; out[o++] = (adler >>> 8) & 255; out[o++] = adler & 255;
  return out.subarray(0, o);
}
"""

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

async def b_set(page, js, timeout=40, tries=6, arg=None):
    for _ in range(tries):
        try:
            return await asyncio.wait_for(page.evaluate(js, arg) if arg is not None else page.evaluate(js), timeout=timeout)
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

        print("booting A (watcher, PAUSED)…"); pidA = await boot(pa)
        await b_set(pa, "() => { window.__2d5.game.state.paused = true; }")
        await join(pa, "A"); print("  A ready")

        print("booting B (swinger, paused, patched)…"); pidB = await boot(pb)
        await b_set(pb, "() => { window.__2d5.game.state.paused = true; }")
        await b_set(pb, SWING_PATCH)
        await join(pb, "B"); print("  B ready")
        for _ in range(30):
            r = [x for x in roster() if x["pid"] == pidB]
            if r and r[0]["s"]["m"] == "swing":
                print("  B swinging per server"); break
            await asyncio.sleep(1.0)
        await asyncio.sleep(3)
        # aim A's lens up toward the swing arc
        await b_set(pa, "() => { window.__2d5.game.motor.position.set(97, 437.5, 299); }")
        await asyncio.sleep(1.2)
        await b_set(pa, "() => { const L = window.__2d5.game.lens; L.reset({yaw: -1.05, pitch: -0.55, zoom: 3.4}); }")
        await asyncio.sleep(1.5)

        res = await b_set(pa, FULL_RENDER, timeout=120, tries=3)
        print("\n=== FULL-FRAME DIFFS ===")
        print(json.dumps(res, indent=1))

        for w, name in [(1, "/tmp/fr1_group.png"), (2, "/tmp/fr2_hidden.png"), (3, "/tmp/fr3_root.png")]:
            data = await b_set(pa, DUMP, timeout=120, tries=3, arg=w)
            if data and data.startswith("data:image"):
                open(name, "wb").write(base64.b64decode(data.split(",", 1)[1]))
                print("saved", name)
            else:
                print("dump fail", w, str(data)[:120])

        print("\nconsole errors:", json.dumps(errs[:8], indent=1) if errs else "none")
        await b1.close(); await b2.close()

asyncio.run(main())
