#!/usr/bin/env python3
"""Rope render-path deep diagnostic.

The rope mesh is visible+in-scene+streamed but its onBeforeRender never fires.
This probe isolates the cause: hooks ghost body + tag + rope + control meshes
(root-level clones with the same and a fresh material), snapshots renderer.info
and the scene-graph state of each.
"""
import asyncio, json, os, time, urllib.request
from playwright.async_api import async_playwright

BASE = os.environ.get("MP_BASE", "https://prototype-five-pi-32.vercel.app").rstrip("/")
ROOM = f"roper-{int(time.time())}"
DECK = [96, 435, 296.5]

SWING_PATCH = open("/tmp/swing_patch.js").read() if os.path.exists("/tmp/swing_patch.js") else ""

RECON = r"""
(() => {
  const out = { hooks: {} };
  const eng = window.__2d5.engine;
  const mp = window.__2d5.mp;
  const gh = [...mp.ghosts.values()][0];
  if (!gh) return { err: "no ghost" };
  const mk = (label, obj) => {
    if (!obj) { out.hooks[label] = "ABSENT"; return; }
    obj.__fires = 0;
    obj.onBeforeRender = () => { obj.__fires++; };
    out.hooks[label] = { name: obj.name, parent: obj.parent?.name || "?", visible: obj.visible,
      parVisible: obj.parent?.visible, layers: obj.layers?.mask, renderOrder: obj.renderOrder,
      castShadow: obj.castShadow, matVisible: obj.material?.visible,
      matType: obj.material?.type, defines: obj.material?.defines ? Object.keys(obj.material.defines) : null,
      transparent: obj.material?.transparent, depthWrite: obj.material?.depthWrite,
      geoHasIndex: !!obj.geometry?.index, geoDrawRange: JSON.stringify(obj.geometry?.drawRange),
      bounds: obj.geometry?.boundingSphere ? { c: [+obj.geometry.boundingSphere.center.x.toFixed(1), +obj.geometry.boundingSphere.center.y.toFixed(1), +obj.geometry.boundingSphere.center.z.toFixed(1)], r: +obj.geometry.boundingSphere.radius.toFixed(1) } : null };
  };
  mk("rope", gh.rope?.mesh);
  mk("tag", gh.tag);
  gh.group.traverse(o => { if (o.name === "mp-ghost-body" && !out.hooks.body) mk("body", o); });
  window.__probe = { rope: gh.rope?.mesh, tag: gh.tag };
  const rm = gh.rope?.mesh?.material;
  if (rm) {
    out.ropeMat = { card: !!rm.uniforms?.card?.value, cardTex: rm.uniforms?.card?.value?.image ? { w: rm.uniforms.card.value.image.width, h: rm.uniforms.card.value.image.height } : null,
      cardVer: rm.uniforms?.card?.value?.version, cutoff: rm.uniforms?.cutoff?.value, coverage: rm.uniforms?.coverage?.value,
      prog: !!rm.program, progKey: rm.program?.cacheKey?.slice(0, 80) };
  }
  const tm = gh.tag?.material;
  if (tm) out.tagMat = { prog: !!tm.program, card: !!tm.uniforms?.card?.value, transparent: tm.transparent };
  out.camera = { layers: eng.camera.layers?.mask, pos: eng.camera.position ? [+eng.camera.position.x.toFixed(1), +eng.camera.position.y.toFixed(1), +eng.camera.position.z.toFixed(1)] : null };
  out.ghostPos = [+gh.group.position.x.toFixed(1), +gh.group.position.y.toFixed(1), +gh.group.position.z.toFixed(1)];
  out.ghostDist = out.camera.pos ? Math.hypot(out.camera.pos[0]-out.ghostPos[0], out.camera.pos[1]-out.ghostPos[1], out.camera.pos[2]-out.ghostPos[2]).toFixed(1) : null;
  return out;
})()
"""

COUNT = r"""
(() => {
  const eng = window.__2d5.engine;
  const gh = [...window.__2d5.mp.ghosts.values()][0];
  const grab = (o) => o && o.__fires !== undefined ? o.__fires : null;
  const res = { rope: grab(gh?.rope?.mesh), tag: grab(gh?.tag), body: null };
  gh?.group?.traverse(o => { if (o.name === "mp-ghost-body" && res.body === null) res.body = grab(o); });
  const r = gh?.rope?.mesh;
  if (r) res.ropeNow = { visible: r.visible, parVisible: r.parent?.visible, parParVis: r.parent?.parent?.visible, inScene: (() => { let p = r; while (p) { if (p === eng.scene) return true; p = p.parent; } return false; })(), matVisible: r.material?.visible };
  return res;
})()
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

async def b_set(page, js, timeout=40, tries=6):
    for _ in range(tries):
        try:
            return await asyncio.wait_for(page.evaluate(js), timeout=timeout)
        except Exception as e:
            print("  b_set fail:", str(e)[:180])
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
        pa.on("console", lambda m: m.type == "error" and print("A console ERR:", m.text[:300]))
        pb.on("console", lambda m: m.type == "error" and print("B console ERR:", m.text[:300]))

        print("booting A…"); pidA = await boot(pa)
        await b_set(pa, "() => { window.__2d5.game.state.paused = true; }")
        await join(pa, "A"); print("  A ready", pidA)

        print("booting B…"); pidB = await boot(pb)
        await b_set(pb, "() => { window.__2d5.game.state.paused = true; }")
        await b_set(pb, SWING_PATCH)
        await b_set(pb, f"() => {{ window.__2d5.game.motor.position.set({DECK[0]},{DECK[1]},{DECK[2]}); }}")
        await join(pb, "B")
        for _ in range(30):
            r = [x for x in roster() if x["pid"] == pidB]
            if r and r[0]["s"]["m"] == "swing":
                print("  B swinging per server")
                break
            await asyncio.sleep(1.0)

        await asyncio.sleep(2)
        recon = await b_set(pa, RECON, timeout=60, tries=3)
        print("\n=== RECON ===")
        print(json.dumps(recon, indent=1)[:2600])
        await asyncio.sleep(6)
        counts = await b_set(pa, COUNT, timeout=60, tries=3)
        print("\n=== RENDER FIRE COUNTS (6s) ===")
        print(json.dumps(counts, indent=1))
        await b1.close(); await b2.close()

asyncio.run(main())
