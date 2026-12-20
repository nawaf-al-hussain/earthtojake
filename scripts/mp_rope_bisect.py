#!/usr/bin/env python3
"""Ghost-group render bisection (paused watcher, deterministic):
O1: does the ghost BODY render under the ortho cam? (group transform sanity)
O2: cube control built into the ghost group — visible?
F-series (fresh scene + ortho): rope alone under (a) new Group, (b) + body,
(c) + nested scene, (d) + tag — which sibling kills the rope?"""
import asyncio, json, os, time, urllib.request
from playwright.async_api import async_playwright

BASE = os.environ.get("MP_BASE", "https://prototype-five-pi-32.vercel.app").rstrip("/")
ROOM = f"bisect-{int(time.time())}"
SWING_PATCH = open("/tmp/swing_patch.js").read()

BISECT = r"""
() => {
  try {
    const gh = [...window.__2d5.mp.ghosts.values()][0];
    if (!gh || !gh.rope) return { err: "no rope" };
    const T = window.__2d5.three, eng = window.__2d5.engine;
    const rope = gh.rope.mesh, group = gh.group;
    const out = {};
    const mkCam = (center, dist) => {
      const cam = new T.Ortho(-9, 9, 9, -9, 0.5, 160);
      cam.position.set(center.x, center.y + 2, center.z + dist);
      cam.lookAt(center.x, center.y, center.z);
      return cam;
    };
    const shoot = (scene, cam, W = 256, H = 256) => {
      scene.updateMatrixWorld(true);
      const rt = new T.RT(W, H);
      eng.renderer.setRenderTarget(rt);
      eng.renderer.render(scene, cam);
      eng.renderer.setRenderTarget(null);
      const buf = new Uint8Array(W * H * 4);
      eng.renderer.readRenderTargetPixels(rt, 0, 0, W, H, buf);
      rt.dispose?.();
      return buf;
    };
    const stats = (buf) => {
      let cream = 0, lit = 0, dark = 0;
      for (let i = 0; i < buf.length; i += 4) {
        const r = buf[i], g = buf[i + 1], b = buf[i + 2];
        if (r > 175 && g > 155 && b > 105 && r >= b - 25) cream++;
        if (r > 60 || g > 60 || b > 60) lit++;
        if (r < 25 && g < 25 && b < 35) dark++;
      }
      return { cream, lit, dark };
    };
    const gp = group.position;
    // ---- O1: body visibility + group scale sanity (engine scene, ortho on ghost)
    const cam1 = mkCam({ x: gp.x, y: gp.y + 1, z: gp.z }, 14);
    const sAll = stats(shoot(eng.scene, cam1));
    gh.group.traverse(o => { if (o.name === "mp-ghost-body") o.visible = false; });
    const sNoBody = stats(shoot(eng.scene, cam1));
    gh.group.traverse(o => { if (o.name === "mp-ghost-body") o.visible = true; });
    out.bodyDiff = { litWith: sAll.lit, litWithout: sNoBody.lit, delta: sAll.lit - sNoBody.lit };
    out.groupScale = gh.group.scale.x;
    out.groupVisible = gh.group.visible;
    out.bodyWorld = (() => { let b = null; gh.group.traverse(o => { if (o.name === "mp-ghost-body" && !b) b = o; }); const v = new T.V3().setFromMatrixPosition(b.matrixWorld); return [+v.x.toFixed(1), +v.y.toFixed(1), +v.z.toFixed(1)]; })();

    // ---- O2: cube control inside the ghost group (engine scene)
    let cube = null;
    try {
      const bb = new T.Batch();
      bb.box(0, 5, 0, 0.6, 0.6, 0.6, { color: 0xffffff, kind: "paint", glow: 0, ao: 1 });
      cube = bb.build(eng.scene.constructor === Object ? eng : eng, { name: "mp-cube-ctrl", parent: eng.scene });
      // build() adds to eng.scene; move into ghost group at local (0,5,0)
      eng.scene.remove(cube);
      group.add(cube);
      cube.position.set(0, 5, 0);
      const cam2 = mkCam({ x: gp.x, y: gp.y + 5, z: gp.z }, 14);
      const withCube = stats(shoot(eng.scene, cam2));
      cube.visible = false;
      const noCube = stats(shoot(eng.scene, cam2));
      cube.visible = true;
      out.cubeInGroup = { litWith: withCube.lit, litWithout: noCube.lit, delta: withCube.lit - noCube.lit };
    } catch (e) { out.cubeErr = String(e && e.message || e); }

    // ---- F-series: fresh scene + rope + siblings
    const fresh = new (eng.scene.constructor)();
    const camF = mkCam({ x: 0, y: 6, z: 0 }, 24);
    const place = () => { rope.position.set(0, 0, 0); rope.rotation.set(0, 0, 0); rope.scale.setScalar(1); };
    constrestore = null;
    const oldParent = rope.parent;
    const run = (label, setup, teardown) => {
      try {
        setup();
        place();
        const s = stats(shoot(fresh, camF));
        out[label] = s;
        teardown();
      } catch (e) { out[label + "_err"] = String(e && e.message || e); }
    };
    // (a) rope alone under new Group
    const g1 = new (group.constructor)();
    run("F1_rope_alone", () => { fresh.add(g1); g1.add(rope); }, () => { g1.remove(rope); fresh.remove(g1); });
    // (b) rope + body subtree (mp-ghost-scene)
    let bodyScene = null;
    group.traverse(o => { if (o.name === "mp-ghost-scene" && !bodyScene) bodyScene = o; });
    run("F2_rope_plus_bodyScene", () => { fresh.add(g1); g1.add(rope); if (bodyScene) { bodyScene.updateMatrixWorld(true); fresh.add(bodyScene); bodyScene.position.set(0, 0, 0); } }, () => { if (bodyScene) { fresh.remove(bodyScene); group.add(bodyScene); } g1.remove(rope); fresh.remove(g1); });
    // (c) rope + tag
    run("F3_rope_plus_tag", () => { fresh.add(g1); g1.add(rope); if (gh.tag) { fresh.add(gh.tag); gh.tag.position.set(0, 2.2, 0); } }, () => { if (gh.tag) { fresh.remove(gh.tag); group.add(gh.tag); } g1.remove(rope); fresh.remove(g1); });
    // restore rope to group
    group.add(rope); place();
    if (cube) { group.remove(cube); try { cube.geometry.dispose?.(); cube.material.dispose?.(); } catch {} }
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

        res = await b_set(pa, BISECT, timeout=150, tries=3)
        print("\n=== BISECTION ===")
        print(json.dumps(res, indent=1))
        print("\nconsole errors:", json.dumps(errs[:8], indent=1) if errs else "none")
        await b1.close(); await b2.close()

asyncio.run(main())
