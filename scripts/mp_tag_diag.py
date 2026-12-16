#!/usr/bin/env python3
"""Single-page ghost diagnostic.

One real browser + one fake presence row (node fake_presence.js). After the
ghost actor spawns, probe everything that decides whether the nametag card
(and the rope, under a forced swing) is actually on screen:

  - tag world position projected through the camera (NDC, inside frame?)
  - card normal · (camera - tagPos): is the card facing the camera?
  - mesh.visible / material / geometry counts
  - rope mesh under mp.pose('swing'): visible, non-degenerate, projected
  - the ghost body mesh: name, visible, world position
  - game.lens: writable pitch/zoom for a close-up capture
Then take one zoomed capture for a visual read.
"""
import asyncio, base64, json, subprocess, sys, time
from playwright.async_api import async_playwright

PORT = 8802
ROOM = f"diag-{int(time.time())}"
URL = f"http://127.0.0.1:{PORT}/?room={ROOM}"

PRESERVE = """
const origGetContext = HTMLCanvasElement.prototype.getContext;
HTMLCanvasElement.prototype.getContext = function(type, attrs) {
  if (type === "webgl2" || type === "webgl") {
    attrs = Object.assign({}, attrs || {}, { preserveDrawingBuffer: true });
  }
  return origGetContext.call(this, type, attrs);
};
"""

CAPTURE_WRAP = open("/home/z/my-project/work/repo-earthtojake/scripts/_capture_wrap.js").read()

DIAG = """
() => {
  const mp = window.__2d5.mp, eng = window.__2d5.engine, V3 = window.__2d5.three.V3;
  if (!mp) return null;
  const out = { ghosts: [], lens: {} };
  const cam = eng.camera;
  const V = window.__2d5.three.V3;
  for (const [pid, g] of mp.ghosts) {
    const rec = { pid, hasAct: !!g.act, mode: g.mode, buf: g.buf.length,
      groupPos: [g.group.position.x, g.group.position.y, g.group.position.z],
      groupRot: g.group.rotation.y, groupVisible: g.group.visible,
      groupParent: g.group.parent && g.group.parent.type,
      tagPresent: !!g.tag, bodyMesh: null, rope: null };
    let body = null;
    g.group.traverse((o) => { if (o.name === "mp-ghost-body") body = o; });
    if (body) rec.bodyMesh = {
      visible: body.visible, type: body.type,
      worldPos: (() => { const v = new V3(); body.getWorldPosition(v); return [v.x, v.y, v.z]; })(),
      childCount: g.group.children.length,
      children: g.group.children.map((c) => c.name || c.type),
    };
    if (g.tag) {
      g.tag.updateWorldMatrix(true, false);
      const pos = new V3(); g.tag.getWorldPosition(pos);
      const ndc = pos.clone().project(cam);
      const nrm = new V3(0, 0, 1).transformDirection(g.tag.matrixWorld);
      const toCam = cam.position.clone().sub(pos).normalize();
      rec.tag = {
        ndc: [+ndc.x.toFixed(3), +ndc.y.toFixed(3), +ndc.z.toFixed(3)],
        inFrame: Math.abs(ndc.x) < 1 && Math.abs(ndc.y) < 1 && ndc.z < 1,
        worldPos: [+pos.x.toFixed(2), +pos.y.toFixed(2), +pos.z.toFixed(2)],
        facingDot: +nrm.dot(toCam).toFixed(3),
        visible: g.tag.visible,
        scale: [g.tag.scale.x, g.tag.scale.y, g.tag.scale.z],
        geoPos: g.tag.geometry.attributes.position.array.slice(0, 6).map((n) => +n.toFixed(2)),
      };
    }
    if (g.rope) {
      const arr = g.rope.pos.array;
      let nz = 0;
      for (let i = 0; i < arr.length; i++) if (arr[i] !== 0) nz++;
      rec.rope = { visible: g.rope.mesh.visible, nonZero: nz, verts: arr.length / 3 };
      if (g.rope.mesh.visible) {
        // project every ribbon vertex: is the rope inside the camera frame?
        // (positions are group-LOCAL — through the mesh's world matrix first)
        const V3c = window.__2d5.three.V3;
        const MW = g.rope.mesh.matrixWorld;
        let minX = 9, maxX = -9, minY = 9, maxY = -9, allBehind = true;
        for (let i = 0; i < arr.length; i += 3) {
          const ndc = new V3c(arr[i], arr[i + 1], arr[i + 2]).applyMatrix4(MW).project(cam);
          if (ndc.z < 1) allBehind = false;
          minX = Math.min(minX, ndc.x); maxX = Math.max(maxX, ndc.x);
          minY = Math.min(minY, ndc.y); maxY = Math.max(maxY, ndc.y);
        }
        rec.rope.ndc = { x: [+minX.toFixed(2), +maxX.toFixed(2)], y: [+minY.toFixed(2), +maxY.toFixed(2)], allBehind };
        rec.rope.inFrame = !allBehind && maxX > -1 && minX < 1 && maxY > -1 && minY < 1;
        rec.rope.verts3d = [arr[0], arr[1], arr[2], arr[36], arr[37], arr[38]].map((n) => +n.toFixed(2));
      }
    }
    out.ghosts.push(rec);
  }
  const lens = window.__2d5.game.lens;
  for (const k of ["yaw", "pitch", "zoom", "flight", "focus"]) {
    try { out.lens[k] = typeof lens[k] === "number" ? +lens[k].toFixed(3) : lens[k]; } catch {}
  }
  try { lens.pitch = 0.28; lens.zoom = 2.6; out.lens.afterSet = [+lens.pitch.toFixed(3), +lens.zoom.toFixed(3)]; } catch (e) { out.lens.setError = String(e); }
  out.camPos = [cam.position.x, cam.position.y, cam.position.z];
  out.camQuat = [cam.quaternion.x, cam.quaternion.y, cam.quaternion.z, cam.quaternion.w];
  return out;
}
"""

async def main():
    shim = subprocess.Popen(["node", "/home/z/my-project/work/repo-earthtojake/prototype/tools/mp_local_server.js",
                             "/home/z/my-project/work/repo-earthtojake/prototype/public"],
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                            env={"PATH": "/usr/bin:/bin:/usr/local/bin", "MP_PORT": str(PORT)})
    fake = None
    time.sleep(1.0)
    fake = subprocess.Popen(["node", "/home/z/my-project/work/repo-earthtojake/scripts/fake_presence.js",
                             f"http://127.0.0.1:{PORT}", ROOM],
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    ok = False
    try:
        async with async_playwright() as p:
            browser = await p.chromium.launch(headless=True, args=[
                "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
                "--disable-frame-rate-limit"])
            ctx = await browser.new_context(viewport={"width": 900, "height": 506})
            await ctx.add_init_script(PRESERVE)
            page = await ctx.new_page()
            errs = []
            page.on("pageerror", lambda e: errs.append(str(e)[:200]))
            await page.goto(URL, wait_until="domcontentloaded", timeout=90000)
            await page.wait_for_selector("#dawn.ready", state="attached", timeout=300000)
            for _ in range(120):
                if await page.evaluate("() => !!window.__2d5.mp"): break
                await page.wait_for_timeout(2000)
            print("mp up; waiting for ghost actor…")
            for _ in range(60):
                st = await page.evaluate(DIAG)
                if st and st["ghosts"] and st["ghosts"][0]["hasAct"]:
                    break
                await page.wait_for_timeout(2000)
            await page.wait_for_timeout(4000)  # settle pop-in + snapshots

            d1 = await page.evaluate(DIAG)
            print("IDLE DIAG:", json.dumps(d1, indent=1))

            # close-up capture with the (hopefully) lowered camera — IDLE first
            await page.evaluate(CAPTURE_WRAP)
            shot = None
            for _ in range(25):
                await page.wait_for_timeout(1000)
                shot = await page.evaluate("() => window.__mpShot")
                if shot: break
            if shot and shot.startswith("data:image/png;base64,"):
                open("/home/z/my-project/download/mp-diag-idle.png", "wb").write(base64.b64decode(shot.split(",", 1)[1]))
                print("captured mp-diag-idle.png")

            await page.evaluate("() => { window.__2d5.mp.pose('swing'); }")
            await page.wait_for_timeout(3000)
            d2 = await page.evaluate(DIAG)
            print("SWING DIAG:", json.dumps(d2, indent=1))
            await page.wait_for_timeout(1500)
            shot = None
            for _ in range(25):
                await page.wait_for_timeout(1000)
                shot = await page.evaluate("() => window.__mpShot")
                if shot: break
            if shot and shot.startswith("data:image/png;base64,"):
                open("/home/z/my-project/download/mp-diag-swing.png", "wb").write(base64.b64decode(shot.split(",", 1)[1]))
                print("captured mp-diag-swing.png")
            await page.evaluate("() => { window.__2d5.mp.pose(null); }")
            print("pageerrors:", errs[:5])

            # --- A/B render test: proven tag at scene root vs fresh rope-quad under group ---
            ab = await page.evaluate("""() => {
              const mp = window.__2d5.mp, eng = window.__2d5.engine, T = window.__2d5.three;
              const g = [...mp.ghosts.values()][0];
              if (!g) return 'no ghost';
              window.__abTest = {};
              window.__mpShot = null;  // drop the stale swing capture
              // TEST A: the PROVEN tag card, moved to the SCENE ROOT at the anchor spot
              if (g.tag) {
                g.group.remove(g.tag);
                eng.scene.add(g.tag);
                const a = g.sa.anchor || { x: g.group.position.x, y: g.group.position.y + 5, z: g.group.position.z };
                g.tag.position.set(a.x - 1.2, a.y - 2.5, a.z);
                g.tag.quaternion.copy(eng.camera.quaternion);
                g.tag.scale.setScalar(3);
                window.__abTest.tagMoved = true;
              }
              // TEST B: a FRESH rope-style batch quad, remove+re-add under the ghost group
              const cv = document.createElement('canvas');
              cv.width = 8; cv.height = 64;
              const cx = cv.getContext('2d');
              cx.fillStyle = '#40ff70'; cx.fillRect(0, 0, 8, 64);
              const tex = new T.Tex(); tex.image = cv; tex.colorSpace = T.SRGB; tex.needsUpdate = true;
              const b = new T.Batch();
              const at = (color, kind, glow = 0) => ({ color, kind, glow, ao: 1 });
              const e = 0.01;
              for (let i = 0; i < 10; i++)
                b.quad([0,0,0],[e,0,0],[e,e,0],[0,e,0], at(0xffffff, 'paint', 1), [[0,0],[1,0],[1,1],[0,1]]);
              b.build(eng, { side: T.DoubleSide, map: tex, name: 'mp-abtest-card' });
              const m = eng.scene.getObjectByName('mp-abtest-card');
              if (m) {
                eng.scene.remove(m);
                g.group.add(m);
                m.frustumCulled = false;
                // strip ribbon: 2 wide, 2.5 tall, facing +z local, offset to the side
                const p = m.geometry.attributes.position;
                for (let q = 0; q < 10; q++) {
                  const o2 = q * 12, yy = 1.5 + q * 0.25;
                  p.array[o2]=0.8; p.array[o2+1]=yy; p.array[o2+2]=0;
                  p.array[o2+3]=1.6; p.array[o2+4]=yy; p.array[o2+5]=0;
                  p.array[o2+6]=1.6; p.array[o2+7]=yy+0.25; p.array[o2+8]=0;
                  p.array[o2+9]=0.8; p.array[o2+10]=yy+0.25; p.array[o2+11]=0;
                }
                p.needsUpdate = true;
                window.__abTest.freshQuad = true;
              }
              // dump BOTH meshes' full render state for an offline diff
              const dump = (m) => {
                if (!m) return null;
                const mat = m.material;
                const gp = m.geometry.attributes.position;
                return {
                  parent: m.parent.name || m.parent.type,
                  visible: m.visible, renderOrder: m.renderOrder,
                  layers: m.layers.mask, frustumCulled: m.frustumCulled,
                  matrixAutoUpdate: m.matrixAutoUpdate,
                  scale: [m.scale.x, m.scale.y, m.scale.z],
                  mat: {
                    type: mat.type, name: mat.name,
                    visible: mat.visible, side: mat.side, transparent: mat.transparent,
                    depthTest: mat.depthTest, depthWrite: mat.depthWrite,
                    alphaTest: mat.alphaTest, opacity: mat.opacity,
                    mapImg: mat.uniforms?.map?.value?.image ? { w: mat.uniforms.map.value.image.width, h: mat.uniforms.map.value.image.height } : null,
                    defines: mat.defines, programCompiled: !!mat.program,
                    vertexShaderHead: (mat.vertexShader || '').slice(0, 60),
                  },
                  geo: {
                    drawStart: m.geometry.drawRange.start, drawCount: m.geometry.drawRange.count,
                    indexCount: m.geometry.index ? m.geometry.index.count : -1,
                    posCount: gp.count, posVersion: gp.version, posUsage: gp.usage,
                    boundingSphere: m.geometry.boundingSphere ? [m.geometry.boundingSphere.radius, ...Object.values(m.geometry.boundingSphere.center).map((n) => +n.toFixed(2))] : null,
                  },
                  worldMat: [...m.matrixWorld.elements].map((n) => +n.toFixed(3)),
                };
              };
              window.__abTest.ropeState = dump(g.rope ? g.rope.mesh : null);
              window.__abTest.greenState = dump(m);
              // TEST C: the rope mesh wearing the PROVEN green material —
              // if the rope shows up green, its own material is the problem;
              // if it stays invisible, the streamed geometry is.
              if (g && g.rope && m) {
                g.rope.mesh.material = m.material;
                window.__2d5.mp.pose('swing');
                window.__abTest.ropeWearsGreen = true;
              }
              return window.__abTest;
            }""")
            print("AB RESULT:", json.dumps(ab, indent=1))
            await page.wait_for_timeout(1200)
            shot = None
            for _ in range(25):
                await page.wait_for_timeout(1000)
                shot = await page.evaluate("() => window.__mpShot")
                if shot: break
            if shot and shot.startswith("data:image/png;base64,"):
                open("/home/z/my-project/download/mp-diag-ab.png", "wb").write(base64.b64decode(shot.split(",", 1)[1]))
                print("captured mp-diag-ab.png")
            assert not errs, f"pageerrors: {errs[:5]}"
            ok = True
            await ctx.close()
            await browser.close()
    finally:
        if fake: fake.terminate()
        shim.terminate()
    print("DIAG:", "PASS" if ok else "FAIL")
    sys.exit(0 if ok else 1)

asyncio.run(main())
