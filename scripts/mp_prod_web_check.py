#!/usr/bin/env python3
"""Production E2E for the ghost web — both renderer paths against the
deployed stack. Posts a swinging fake presence row straight to the REAL
/api/mp (the handler stores the row verbatim), boots the deployed page
twice (ink path plain; rope path via ?mpnomw = the stale-bundle case),
aims analytically, captures web-present vs web-detached frames."""
import asyncio, base64, json, os, sys, time, urllib.request
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from mp_web_pixel_proof import INIT, ev, wait_web, SHOT_DIR

BASE = "https://prototype-five-pi-32.vercel.app"
GHOST_P = [96.8, 460.3, 294.5]
ANCHOR = [88, 464, 287]

def fake_swing(room, pid):
    while True:
        try:
            body = json.dumps({
                "room": room, "pid": pid, "name": "Probe", "color": "6fd08c",
                "s": {"p": GHOST_P, "v": [0, 0, 0], "yaw": 3.14, "run": 0,
                      "m": "swing", "a": ANCHOR, "h": 1, "tn": 0.94, "dv": 0, "cl": 20, "td": 99},
            }).encode()
            req = urllib.request.Request(f"{BASE}/api/mp", data=body,
                                         headers={"content-type": "application/json"})
            urllib.request.urlopen(req, timeout=8)
        except Exception:
            pass
        time.sleep(0.5)


async def run(tag, extra, want_fb):
    import threading
    from playwright.async_api import async_playwright
    room = f"prodweb-{int(time.time())}-{tag}"
    threading.Thread(target=fake_swing, args=(room, f"prod-probe-{tag}"), daemon=True).start()
    print(f"--- prod {tag}: room={room} fb={want_fb} ---", flush=True)
    async with async_playwright() as p:
        br = await p.chromium.launch(headless=True, args=[
            "--use-gl=angle", "--use-angle=swiftshader",
            "--enable-unsafe-swiftshader", "--disable-frame-rate-limit"])
        page = await (await br.new_context(viewport={"width": 560, "height": 315})).new_page()
        page.on("console", lambda m: print(f"    [A:{m.type}]", m.text[:190], flush=True)
                if m.type == "error" or "web:" in m.text else None)
        await page.add_init_script(INIT)
        await page.goto(f"{BASE}/?room={room}{extra}", wait_until="domcontentloaded", timeout=120000)
        await page.wait_for_selector("#dawn.ready", state="attached", timeout=400000)
        for _ in range(60):
            try:
                if await asyncio.wait_for(page.evaluate("() => !!window.__2d5.mp"), timeout=20):
                    break
            except Exception:
                pass
            await page.wait_for_timeout(2000)
        # join needs a name
        try:
            await ev(page, "() => { const i = document.querySelector('#mp-name'); i.value = 'Obs'; const b = document.querySelector('#mp-join'); b.click(); }", timeout=25, tries=2)
        except Exception:
            pass
        g = await wait_web(page, want_fb, timeout_s=100)
        if not g:
            pr = await ev(page, "() => window.__mpProbe", timeout=25, tries=1)
            print(f"  web never streamed: {json.dumps(pr)[:400]}", flush=True)
            await br.close()
            return {"err": "no web"}
        print("  ghost state:", json.dumps(g), flush=True)
        res = await ev(page, MACRO_AIM, timeout=240, tries=1)
        marks = await ev(page, "() => window.__macroMarks", timeout=20, tries=1)
        print("  marks:", json.dumps(marks), flush=True)
        if res and res.get("pngVis"):
            os.makedirs(SHOT_DIR, exist_ok=True)
            for k in ("pngVis", "pngHid"):
                open(os.path.join(SHOT_DIR, f"prod_{tag}_{k}.png"), "wb").write(
                    base64.b64decode(res[k].split(",", 1)[1]))
            res.pop("pngVis"); res.pop("pngHid")
        print("  macro:", json.dumps(res, default=str)[:500], flush=True)
        await br.close()
        return res


MACRO_AIM = r"""
async () => {
  const out = {};
  const marks = (window.__macroMarks = []);
  const mark = (m) => marks.push([Math.round(performance.now()), String(m)]);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  try {
    mark("start");
    const mp = window.__2d5.mp;
    let gh = null;
    for (let i = 0; i < 40 && !gh; i++) {
      for (const g of mp.ghosts.values()) if (g.web) { gh = g; break; }
      if (!gh) await sleep(500);
    }
    if (!gh) return { err: "no ghost with web" };
    const kind = gh.web.__mpRope ? "rope" : "ink";
    const mesh = kind === "rope" ? gh.web.mesh : gh.web.ink.inkMesh;
    out.kind = kind;
    out.inkDraw = kind === "ink" ? mesh.geometry.drawRange.count : null;
    const wr = gh.act && gh.act.wrists ? gh.act.wrists[(gh.sa.hand | 0) < 0 ? 1 : 0] : null;
    const wpos = wr ? [wr.x, wr.y, wr.z] : [+gh.group.position.x.toFixed(1), +gh.group.position.y.toFixed(1) + 1.3, +gh.group.position.z.toFixed(1)];
    const an = gh.sa.anchor;
    const T = [(wpos[0] + an.x) / 2, (wpos[1] + an.y) / 2, (wpos[2] + an.z) / 2];
    const mot = window.__2d5.game.motor.position;
    const dx = T[0] - mot.x, dy = T[1] - (mot.y + 1.2), dz = T[2] - mot.z;
    const dd = Math.hypot(dx, dy, dz) || 0.001;
    const yaw = Math.atan2(dz, -dx), pitch = Math.max(-1.0, Math.min(1.2, -Math.asin(dy / dd)));
    window.__2d5.game.lens.reset({ yaw, pitch, zoom: 5.24 });
    await sleep(400);
    const cnv = document.getElementById("scene");
    const shoot = async () => { await sleep(120); return cnv.toDataURL("image/png"); };
    mark("aim set");
    const vis = await shoot();
    mark("vis shot");
    const par = mesh.parent;
    mesh.removeFromParent();
    await sleep(250);
    const hid = await shoot();
    mark("hid shot");
    par.add(mesh);
    out.pngVis = vis; out.pngHid = hid;
    return out;
  } catch (e) {
    mark("ERROR " + ((e && e.message) || e));
    return { err: String((e && e.message) || e) };
  }
}"""


async def main():
    ink = await run("ink", "", False)
    rope = await run("rope", "&mpnomw", True)
    ok = {
        "ink": not ink.get("err") and ink.get("kind") == "ink" and (ink.get("inkDraw") or 0) > 0,
        "rope": not rope.get("err") and rope.get("kind") == "rope",
    }
    print("\nPROD RESULT:", json.dumps(ok), flush=True)
    print("PROD", "PASS" if all(ok.values()) else "FAIL", flush=True)
    return 0 if all(ok.values()) else 1

if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
