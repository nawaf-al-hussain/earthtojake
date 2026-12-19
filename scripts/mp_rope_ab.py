#!/usr/bin/env python3
"""A/B the rope rendering: MOD_FILE env swaps which mods/mp.js is served.
Screenshots the analytic-aim frame with a swinging fake ghost. One page,
one capture pair (vis = rope present, hid = rope mesh detached)."""
import asyncio, base64, json, os, shutil, signal, subprocess, sys, time, urllib.request
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from mp_web_pixel_proof import (ROOT, PORT, BASE, ROOM, FAKE_PID, GHOST_P, ANCHOR,
                                INIT, fake_presence, ev, wait_web, SHOT_DIR)

AIM = r"""
async () => {
  const mp = window.__2d5.mp;
  let gh = null;
  for (let i = 0; i < 40 && !gh; i++) {
    for (const g of mp.ghosts.values()) if (g.web || g.rope) { gh = g; break; }
    if (!gh) await new Promise((r) => setTimeout(r, 500));
  }
  if (!gh) return { err: "no ghost" };
  const isOld = !!gh.rope, web = gh.rope || gh.web;
  const mesh = isOld ? gh.rope.mesh : (gh.web.__mpRope ? gh.web.mesh : gh.web.ink.inkMesh);
  const wr = gh.act && gh.act.wrists ? gh.act.wrists[(gh.sa.hand | 0) < 0 ? 1 : 0] : null;
  const gp = [+gh.group.position.x.toFixed(2), +gh.group.position.y.toFixed(2), +gh.group.position.z.toFixed(2)];
  const wpos = wr ? [wr.x, wr.y, wr.z] : [gp[0], gp[1] + 1.3, gp[2]];
  const an = gh.sa.anchor;
  const T = [(wpos[0] + an.x) / 2, (wpos[1] + an.y) / 2, (wpos[2] + an.z) / 2];
  const mot = window.__2d5.game.motor.position;
  const dx = T[0] - mot.x, dy = T[1] - (mot.y + 1.2), dz = T[2] - mot.z;
  const dd = Math.hypot(dx, dy, dz) || 0.001;
  const yaw = Math.atan2(dz, -dx);
  const pitch = Math.max(-1.0, Math.min(1.2, -Math.asin(dy / dd)));
  window.__2d5.game.lens.reset({ yaw, pitch, zoom: 5.24 });
  await new Promise((r) => setTimeout(r, 400));
  const cnv = document.getElementById("scene");
  const shoot = async () => { await new Promise((r) => setTimeout(r, 120)); return cnv.toDataURL("image/png"); };
  const vis = await shoot();
  const par = mesh.parent;
  mesh.removeFromParent();
  await new Promise((r) => setTimeout(r, 250));
  const hid = await shoot();
  par.add(mesh);
  return { isOld, kind: isOld ? "old-rope" : (gh.web.__mpRope ? "new-rope" : "ink"),
           aim: [+yaw.toFixed(2), +pitch.toFixed(2)], gp, pngVis: vis, pngHid: hid };
}
"""

MOD_FILE = os.environ.get("MOD_FILE", "new")
URL_EXTRA = os.environ.get("URL_EXTRA", "&mpnomw")

async def main():
    tag = MOD_FILE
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
            page = await (await br.new_context(viewport={"width": 560, "height": 315})).new_page()
            page.on("console", lambda m: print(f"    [A:{m.type}]", m.text[:200], flush=True)
                    if m.type == "error" else None)
            page.on("pageerror", lambda e: print("    [PAGEERROR]", str(e)[:240], flush=True))
            await page.add_init_script(INIT)
            await page.goto(f"{BASE}/?room={ROOM}{URL_EXTRA}", wait_until="domcontentloaded", timeout=90000)
            await page.wait_for_selector("#dawn.ready", state="attached", timeout=300000)
            for _ in range(60):
                try:
                    if await asyncio.wait_for(page.evaluate("() => !!window.__2d5.mp"), timeout=20):
                        break
                except Exception:
                    pass
                await page.wait_for_timeout(2000)
            await asyncio.sleep(10)
            res = await ev(page, AIM, timeout=200, tries=2)
            if res and res.get("pngVis"):
                os.makedirs(SHOT_DIR, exist_ok=True)
                for k in ("pngVis", "pngHid"):
                    open(os.path.join(SHOT_DIR, f"ab_{tag}_{k}.png"), "wb").write(
                        base64.b64decode(res[k].split(",", 1)[1]))
                res.pop("pngVis"); res.pop("pngHid")
            print(f"AB[{tag}]:", json.dumps(res, default=str)[:600])
            await br.close()
    finally:
        api.send_signal(signal.SIGTERM)

if __name__ == "__main__":
    asyncio.run(main())
