#!/usr/bin/env python3
"""Dump the fallback rope's mesh state on a ?mpnomw page (no captures — fast)."""
import asyncio, json, os, subprocess, sys, time, urllib.request, signal
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from mp_web_pixel_proof import (ROOT, PORT, BASE, ROOM, FAKE_PID, GHOST_P, ANCHOR,
                                INIT, fake_presence, ev, boot)

DIAG = r"""
async () => {
  const mp = window.__2d5.mp;
  let gh = null;
  for (let i = 0; i < 40 && !gh; i++) {
    for (const g of mp.ghosts.values()) if (g.web && g.web.__mpRope) { gh = g; break; }
    if (!gh) await new Promise((r) => setTimeout(r, 500));
  }
  if (!gh) return { err: "no rope ghost", ghosts: mp.ghosts.size };
  const w = gh.web, m = w.mesh;
  let top = m, chain = [];
  while (top.parent) { chain.push(top.parent.name || top.parent.type || "?"); top = top.parent; }
  const pos = m.geometry.attributes.position;
  const nor = m.geometry.attributes.normal;
  const tag = gh.tag;
  const texState = (t) => t ? {
    img: t.image ? [t.image.width, t.image.height] : null,
    needsUpdate: t.needsUpdate, version: t.version,
    mipmaps: t.generateMipmaps, minFilter: t.minFilter, magFilter: t.magFilter,
  } : null;
  const matInfo = (m2) => ({
    type: m2.type, side: m2.side, transparent: m2.transparent,
    defines: m2.defines ? Object.keys(m2.defines) : null,
    uniKeys: m2.uniforms ? Object.keys(m2.uniforms) : null,
    map: !!m2.map,
    fragHead: m2.fragmentShader ? m2.fragmentShader.slice(0, 60) : null,
  });
  const geoInfo = (g2) => ({
    attrs: Object.keys(g2.attributes),
    draw: g2.drawRange.count,
    indexCount: g2.index ? g2.index.count : null,
    index0: g2.index ? Array.from(g2.index.array.slice(0, 6)) : null,
  });
  const tagInfo = tag ? {
    vis: tag.visible, mat: matInfo(tag.material), geo: geoInfo(tag.geometry),
    tagTex: texState(tag.material.map),
  } : null;
  return {
    tagInfo,
    vis: m.visible, frustumCulled: m.frustumCulled, castShadow: m.castShadow,
    mat: matInfo(m.material), geo: geoInfo(m.geometry),
    ropeMatTex: texState(m.material.map),
    parentChain: chain, sceneIsTop: top === window.__2d5.engine.scene,
    sceneKids: window.__2d5.engine.scene.children.length,
    drawRange: m.geometry.drawRange.count,
    pos0: Array.from(pos.array.slice(0, 9)).map((v) => +v.toFixed(2)),
    posMid: Array.from(pos.array.slice(54, 63)).map((v) => +v.toFixed(2)),
    nor0: Array.from(nor.array.slice(0, 6)),
    matType: m.material.type, matSide: m.material.side,
    matMap: !!m.material.map, ropeMatTex: texState(m.material.map), matTransparent: m.material.transparent,
    matVisible: m.material.visible, matOpacity: m.material.opacity,
    matColor: m.material.color && "#" + m.material.color.getHexString(),
    wpos: m.matrixWorld.elements.slice(12, 15).map((v) => +v.toFixed(2)),
    ghGroupPos: [+gh.group.position.x.toFixed(2), +gh.group.position.y.toFixed(2), +gh.group.position.z.toFixed(2)],
    ghGroupScale: [+gh.group.scale.x.toFixed(3)],
    ghYaw: +gh.group.rotation.y.toFixed(2),
    anchor: gh.sa.anchor && [+gh.sa.anchor.x.toFixed(1), +gh.sa.anchor.y.toFixed(1), +gh.sa.anchor.z.toFixed(1)],
    wrist: gh.act && gh.act.wrists && [+gh.act.wrists[0].x.toFixed(2), +gh.act.wrists[0].y.toFixed(2), +gh.act.wrists[0].z.toFixed(2)],
    hand: gh.sa.hand, tension: gh.sa.tension, mode: gh.sa.mode,
  };
}
"""

async def main():
    api = subprocess.Popen(
        ["node", os.path.join(ROOT, "scripts", "local_api_server.mjs")],
        env={**os.environ, "PORT": str(PORT), "SWING_PID": FAKE_PID,
             "SWING_ANCHOR": ",".join(str(x) for x in ANCHOR)},
        cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    import threading
    threading.Thread(target=fake_presence, args=(FAKE_PID, ROOM), daemon=True).start()
    try:
        for _ in range(60):
            try:
                urllib.request.urlopen(f"{BASE}/index.html", timeout=2); break
            except Exception:
                time.sleep(0.25)
        from playwright.async_api import async_playwright
        async with async_playwright() as p:
            br = await p.chromium.launch(headless=True, args=[
                "--use-gl=angle", "--use-angle=swiftshader",
                "--enable-unsafe-swiftshader", "--disable-frame-rate-limit"])
            page = await (await br.new_context(viewport={"width": 480, "height": 270})).new_page()
            page.on("console", lambda m: print(f"    [A:{m.type}]", m.text[:180], flush=True)
                    if m.type == "error" or "web:" in m.text else None)
            await page.add_init_script(INIT)
            await page.goto(f"{BASE}/?room={ROOM}&mpnomw", wait_until="domcontentloaded", timeout=90000)
            await page.wait_for_selector("#dawn.ready", state="attached", timeout=300000)
            for _ in range(60):
                try:
                    if await asyncio.wait_for(page.evaluate("() => !!window.__2d5.mp"), timeout=20):
                        break
                except Exception:
                    pass
                await page.wait_for_timeout(2000)
            await asyncio.sleep(8)
            res = await ev(page, DIAG, timeout=120, tries=2)
            print("ROPE DIAG:", json.dumps(res, indent=1, default=str))
            await br.close()
    finally:
        api.send_signal(signal.SIGTERM)

if __name__ == "__main__":
    asyncio.run(main())
