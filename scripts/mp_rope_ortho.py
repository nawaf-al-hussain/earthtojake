#!/usr/bin/env python3
"""Aim-proof rope test on a PAUSED watcher: an ORTHO camera centered on the
ghost renders the ENGINE SCENE to an RT. Diff rope visible vs hidden vs
detached. Also counts draw calls/triangles and inspects the rope texture."""
import asyncio, base64, json, os, time, urllib.request
from playwright.async_api import async_playwright

BASE = os.environ.get("MP_BASE", "https://prototype-five-pi-32.vercel.app").rstrip("/")
ROOM = f"ortho-{int(time.time())}"
SWING_PATCH = open("/tmp/swing_patch.js").read()

ORTHO_TEST = r"""
() => {
  try {
    const gh = [...window.__2d5.mp.ghosts.values()][0];
    if (!gh || !gh.rope) return { err: "no rope" };
    const T = window.__2d5.three, eng = window.__2d5.engine;
    const W = 256, H = 256;
    const rope = gh.rope.mesh, group = gh.group;
    const cam = new T.Ortho(-9, 9, 9, -9, 0.5, 80);
    const gp = group.position;
    const anchor = gh.sa.anchor || { x: gp.x, y: gp.y + 10, z: gp.z };
    const mid = { x: (gp.x + anchor.x) / 2, y: (gp.y + anchor.y) / 2, z: (gp.z + anchor.z) / 2 };
    // camera behind the ghost, looking at the rope midpoint
    const dir = { x: gp.x - anchor.x, y: gp.y - anchor.y, z: gp.z - anchor.z };
    const dl = Math.hypot(dir.x, dir.y, dir.z) || 1;
    cam.position.set(mid.x - dir.x / dl * 30, mid.y - dir.y / dl * 30 + 6, mid.z - dir.z / dl * 30);
    cam.lookAt(mid.x, mid.y, mid.z);
    const grab = () => {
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
    const count = (buf) => {
      let cream = 0, lit = 0;
      for (let i = 0; i < buf.length; i += 4) {
        const r = buf[i], g = buf[i + 1], b = buf[i + 2];
        if (r > 175 && g > 155 && b > 105 && r >= b - 25) cream++;
        if (r > 60 || g > 60 || b > 60) lit++;
      }
      return { cream, lit };
    };
    const r1 = grab();
    const c1 = count(r1);
    rope.visible = false;
    const r2 = grab();
    const c2 = count(r2);
    rope.visible = true;
    // diff r1 vs r2
    let diff = 0;
    for (let i = 0; i < r1.length; i += 4) {
      const d = Math.abs(r1[i] - r2[i]) + Math.abs(r1[i + 1] - r2[i + 1]) + Math.abs(r1[i + 2] - r2[i + 2]);
      if (d > 24) diff++;
    }
    // draw calls with the ortho cam, rope visible vs hidden
    const calls = () => { eng.renderer.info.reset(); return null; };
    let callsVis, callsHid, trisVis, trisHid;
    const shoot = (vis) => {
      rope.visible = vis;
      const rt = new T.RT(W, H);
      eng.renderer.setRenderTarget(rt);
      eng.renderer.info.reset();
      eng.renderer.render(eng.scene, cam);
      eng.renderer.setRenderTarget(null);
      const s = { c: eng.renderer.info.render.calls, t: eng.renderer.info.render.triangles };
      rt.dispose?.();
      return s;
    };
    const s1 = shoot(true);
    const s2 = shoot(false);
    rope.visible = true;
    const tex = rope.material.uniforms?.card?.value;
    return {
      ropeVisCounts: c1, ropeHidCounts: c2, pixelDiff: diff,
      callsVis: s1, callsHid: s2,
      tex: tex ? { w: tex.image?.width, h: tex.image?.height, ver: tex.version } : null,
      anchor: [+anchor.x.toFixed(1), +anchor.y.toFixed(1), +anchor.z.toFixed(1)],
      groupPos: [+gp.x.toFixed(1), +gp.y.toFixed(1), +gp.z.toFixed(1)],
      camPos: [+cam.position.x.toFixed(1), +cam.position.y.toFixed(1), +cam.position.z.toFixed(1)],
      matSide: rope.material.side, matTransparent: rope.material.transparent, matVisible: rope.material.visible,
      ropeVisible: rope.visible, parentIsGroup: rope.parent === gh.group,
    };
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

        print("booting A (watcher, PAUSED)…"); pidA = await boot(pa)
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

        res = await b_set(pa, ORTHO_TEST, timeout=120, tries=3)
        print("\n=== ORTHO AIM-PROOF TEST ===")
        print(json.dumps(res, indent=1))
        print("\nconsole errors:", json.dumps(errs[:8], indent=1) if errs else "none")
        await b1.close(); await b2.close()

asyncio.run(main())
