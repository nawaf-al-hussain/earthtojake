#!/usr/bin/env python3
"""Matrix-state probe: is the ghost group's matrixWorld frozen?
Reads matrixAutoUpdate/matrixWorldAutoUpdate flags, matrix vs matrixWorld,
before/after forced updates, and re-renders to see if the rope/body jump."""
import asyncio, json, os, time, urllib.request
from playwright.async_api import async_playwright

BASE = os.environ.get("MP_BASE", "https://prototype-five-pi-32.vercel.app").rstrip("/")
ROOM = f"mtx-{int(time.time())}"
SWING_PATCH = open("/tmp/swing_patch.js").read()

MTX = r"""
() => {
  try {
    const gh = [...window.__2d5.mp.ghosts.values()][0];
    if (!gh) return { err: "no ghost" };
    const T = window.__2d5.three, eng = window.__2d5.engine;
    const group = gh.group, rope = gh.rope?.mesh;
    const out = {};
    const v3 = (m) => [+m.elements[12].toFixed(2), +m.elements[13].toFixed(2), +m.elements[14].toFixed(2)];
    out.groupPos = [+group.position.x.toFixed(2), +group.position.y.toFixed(2), +group.position.z.toFixed(2)];
    out.groupRotY = +group.rotation.y.toFixed(3);
    out.groupScale = group.scale.x;
    out.groupAutoU = group.matrixAutoUpdate;
    out.groupAutoWU = group.matrixWorldAutoUpdate;
    out.groupMatrixT = v3(group.matrix);
    out.groupMatrixWT = v3(group.matrixWorld);
    // what the BODY mesh reports
    let body = null;
    group.traverse(o => { if (o.name === "mp-ghost-body" && !body) body = o; });
    if (body) {
      out.bodyPos = [+body.position.x.toFixed(2), +body.position.y.toFixed(2), +body.position.z.toFixed(2)];
      out.bodyAutoU = body.matrixAutoUpdate;
      out.bodyAutoWU = body.matrixWorldAutoUpdate;
      out.bodyMatrixWT = v3(body.matrixWorld);
    }
    out.ropeMatrixWT = rope ? v3(rope.matrixWorld) : null;
    // tag
    if (gh.tag) out.tagAutoWU = gh.tag.matrixWorldAutoUpdate, out.tagMatrixWT = v3(gh.tag.matrixWorld);
    // LOCAL PLAYER's actor root for comparison
    const la = window.__2d5.game.actor.root;
    out.localRootAutoWU = la.matrixWorldAutoUpdate;
    out.localRootPos = [+la.position.x.toFixed(2), +la.position.y.toFixed(2), +la.position.z.toFixed(2)];
    out.localRootMatrixWT = v3(la.matrixWorld);
    // local player's skinned mesh
    let lmesh = null;
    la.traverse(o => { if (o.isSkinnedMesh && !lmesh) lmesh = o; });
    if (lmesh) {
      out.localMeshPos = [+lmesh.position.x.toFixed(2), +lmesh.position.y.toFixed(2), +lmesh.position.z.toFixed(2)];
      out.localMeshMatrixWT = v3(lmesh.matrixWorld);
    }
    // force-update the ghost subtree and re-read
    group.updateMatrix(true);
    group.updateMatrixWorld(true);
    out.afterForceMatrixWT = v3(group.matrixWorld);
    out.afterForceBodyWT = body ? v3(body.matrixWorld) : null;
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
        res = await b_set(pa, MTX, timeout=60, tries=3)
        print("\n=== MATRIX STATE ===")
        print(json.dumps(res, indent=1))
        await b1.close(); await b2.close()

asyncio.run(main())
