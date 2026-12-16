#!/usr/bin/env python3
"""End-to-end multiplayer validation — two headless clients, one room.

Hard-won sequencing baked in:
  • boot UNthrottled (throttle compounds boot badly under swiftshader);
  • A pauses through the game's own state while B boots (idle render loop
    frees CPU; the mp mod's separate rAF chain keeps ticking);
  • B teleports across the spawn deck (frame-time >> wall-time makes real
    walks fall off the deck) and settles before parity is asserted;
  • captures via preserveDrawingBuffer + in-task canvas.toDataURL after a
    wrapped rAF frame — the compositor paths (beginFrame / captureScreenshot)
    starve under swiftshader;
  • nomods regression boots after both contexts are closed."""
import asyncio, base64, json, subprocess, sys, time
from playwright.async_api import async_playwright

# optional: --url https://... (runs against a real deployment, no local shim)
args = sys.argv[1:]
base = None
room = "validation-1"
if "--url" in args:
    base = args[args.index("--url") + 1].rstrip("/")
if "--room" in args:
    room = args[args.index("--room") + 1]
PORT = 8800
URL = f"{base}/?room={room}" if base else f"http://127.0.0.1:{PORT}/?room={room}"

PRESERVE = """
const origGetContext = HTMLCanvasElement.prototype.getContext;
HTMLCanvasElement.prototype.getContext = function(type, attrs) {
  if (type === "webgl2" || type === "webgl") {
    attrs = Object.assign({}, attrs || {}, { preserveDrawingBuffer: true });
  }
  return origGetContext.call(this, type, attrs);
};
"""

CAPTURE_WRAP = """
() => {
  window.__mpFrames = 0;
  window.__mpShot = null;
  window.requestAnimationFrame = (function(orig){
    return function(cb){
      return orig(function(t){
        setTimeout(function(){
          cb(t);
          window.__mpFrames++;
          if (window.__mpFrames >= 1 && !window.__mpShot) {
            try {
              const c = document.getElementById('scene') || document.querySelector('canvas');
              window.__mpShot = c.toDataURL('image/png');
            } catch(e) { window.__mpShot = 'ERR:' + e; }
          }
        }, 400);
      });
    };
  })(window.requestAnimationFrame.bind(window));
}
"""

def ident_script(name, color, pid):
    return ("localStorage.setItem('mp-pid','" + pid + "');"
            "localStorage.setItem('mp-name','" + name + "');"
            "localStorage.setItem('mp-color','" + color + "');")

GHOSTS = """
() => {
  const mp = window.__2d5.mp;
  if (!mp) return null;
  return {
    room: mp.room, pid: mp.pid,
    ghosts: [...mp.ghosts.values()].map(g => ({
      name: g.name, mode: g.mode,
      p: [ +g.group.position.x.toFixed(1), +g.group.position.y.toFixed(1), +g.group.position.z.toFixed(1) ],
      hasTag: !!g.tag, snaps: g.buf.length, bones: g.bones.length,
    })),
    self: mp.self,
  };
}
"""

async def boot(page, tag):
    t0 = time.time()
    await page.goto(URL, wait_until="domcontentloaded", timeout=60000)
    await page.wait_for_selector("#dawn.ready", state="attached", timeout=300000)
    # the mod loader polls via rAF (one poll per frame — seconds apart under
    # swiftshader) and only sets window.__2d5.mp at the END of its init, so a
    # one-shot check right after "ready" races the loader: poll instead
    mp_ok = False
    chip = None
    for _ in range(90):
        mp_ok = await page.evaluate("() => !!window.__2d5.mp")
        if mp_ok:
            chip = await page.evaluate("() => document.getElementById('mp-chip')?.textContent")
            break
        await page.wait_for_timeout(2000)
    print(f"  [{tag}] boot {time.time()-t0:.0f}s  mp={mp_ok}  chip={chip!r}")
    return mp_ok

async def capture(ctx, page, path):
    await page.evaluate(CAPTURE_WRAP)
    shot = None
    for _ in range(20):
        await page.wait_for_timeout(1000)
        shot = await page.evaluate("() => window.__mpShot")
        if shot:
            break
    if shot and shot.startswith("data:image/png;base64,"):
        raw = base64.b64decode(shot.split(",", 1)[1])
        open(path, "wb").write(raw)
        print(f"  captured {path} ({len(raw)//1024} KB)")
        return True
    print("  capture failed:", str(shot)[:80])
    return False

async def main():
    shim = None
    if not base:
        shim = subprocess.Popen(["node", "/home/z/my-project/work/repo-earthtojake/prototype/tools/mp_local_server.js",
                                 "/home/z/my-project/work/repo-earthtojake/prototype/public"],
                                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                                env={"PATH": "/usr/bin:/bin:/usr/local/bin", "MP_PORT": str(PORT)})
        time.sleep(1.0)
    ok = False
    try:
        async with async_playwright() as p:
            launch = dict(headless=True, args=[
                "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
                "--disable-frame-rate-limit"])
            # two SEPARATE browser processes: same-process contexts share a
            # renderer main thread and the unthrottled rAF loop of A starves B
            # (B's rAF never services -> netTick never runs -> LINKING forever)
            browserA = await p.chromium.launch(**launch)
            browserB = await p.chromium.launch(**launch)
            browser = browserA  # nomods regression rides in A's process

            ctxA = await browserA.new_context(viewport={"width": 800, "height": 450})
            await ctxA.add_init_script(PRESERVE)
            await ctxA.add_init_script(ident_script("Nova", "e85d4a", "aa000001"))
            pa = await ctxA.new_page()
            errsA = []
            pa.on("pageerror", lambda e: errsA.append(str(e)[:150]))

            ctxB = await browserB.new_context(viewport={"width": 640, "height": 360})
            await ctxB.add_init_script(PRESERVE)
            await ctxB.add_init_script(ident_script("Kestrel", "5aa2e8", "aa000002"))
            pb = await ctxB.new_page()
            errsB = []
            pb.on("pageerror", lambda e: errsB.append(str(e)[:150]))

            print("booting A…")
            await boot(pa, "A")
            await pa.evaluate("() => { window.__2d5.game.state.paused = true; }")
            print("booting B… (A paused through the game's own state)")
            await boot(pb, "B")
            await pb.wait_for_timeout(2500)

            # B teleports 4.3 units ahead-right of A — on the deck AND inside
            # A's camera frame (calibration: +x=right, +z=forward); A stays at spawn
            await pb.evaluate("() => { window.__2d5.game.motor.position.set(96, 460.9, 296.5); }")
            settled = None
            for _ in range(30):
                await pb.wait_for_timeout(1000)
                settled = await pb.evaluate(
                    "() => { const m = window.__2d5.game.motor; return {"
                    "p: [+m.position.x.toFixed(1), +m.position.y.toFixed(1), +m.position.z.toFixed(1)],"
                    "v: [+m.velocity.x.toFixed(1), +m.velocity.y.toFixed(1), +m.velocity.z.toFixed(1)],"
                    "m: m.action.mode }; }")
                if settled["m"] == "ground" and abs(settled["v"][1]) < 0.5:
                    break
            print("B settled:", json.dumps(settled))
            await pb.wait_for_timeout(3000)   # net ticks flow both ways

            ra = await pa.evaluate(GHOSTS)
            rb = await pb.evaluate(GHOSTS)
            print("A sees:", json.dumps(ra))
            print("B sees:", json.dumps(rb))

            assert ra and ra["ghosts"], "A sees no ghosts"
            assert rb and rb["ghosts"], "B sees no ghosts"
            gA = ra["ghosts"][0]; gB = rb["ghosts"][0]
            assert gA["name"] == "Kestrel" and gA["hasTag"], "A's ghost wrong/untagged"
            assert gB["name"] == "Nova", "B's ghost wrong name"
            assert gA["bones"] == 88 and gB["bones"] == 88, "ghost skeleton incomplete"
            def near(p, q, tol=2.5):
                return all(abs(x - y) <= tol for x, y in zip(p, q))
            assert near(gA["p"], rb["self"]["p"]), f"A's ghost {gA['p']} != B self {rb['self']['p']}"
            assert near(gB["p"], ra["self"]["p"]), f"B's ghost {gB['p']} != A self {ra['self']['p']}"
            print("position parity: OK  (A-ghost≈B-self, B-ghost≈A-self)")

            # captures: the OTHER client pauses through the game's own state so
            # the capturing one renders at full speed (frame 2 carries the ghost)
            await pb.evaluate("() => { window.__2d5.game.state.paused = true; }")
            await pa.wait_for_timeout(400)
            shotA = await capture(ctxA, pa, "/home/z/my-project/download/mp-live-A.png")
            await pa.evaluate("() => { window.__2d5.game.state.paused = true; }")
            await pb.evaluate("() => { window.__2d5.game.state.paused = false; }")
            await pb.wait_for_timeout(400)
            shotB = await capture(ctxB, pb, "/home/z/my-project/download/mp-live-B.png")
            print("screenshots:", shotA, shotB)
            print("pageerrors A:", errsA[:4], " B:", errsB[:4])

            await ctxA.close()
            await ctxB.close()
            await browserB.close()
            await asyncio.sleep(1.0)

            # nomods regression
            ctxC = await browser.new_context(viewport={"width": 480, "height": 270})
            pc = await ctxC.new_page()
            await pc.goto(f"{base or f'http://127.0.0.1:{PORT}'}/?nomods", wait_until="domcontentloaded", timeout=60000)
            await pc.wait_for_selector("#dawn.ready", state="attached", timeout=300000)
            assert await pc.evaluate("() => !window.__2d5.mp"), "nomods still spawned mp"
            print("nomods regression: OK")
            ok = True
            await browserA.close()
    finally:
        if shim:
            shim.terminate()
    print("MULTIPLAYER VALIDATION:", "PASS" if ok else "INCOMPLETE")

asyncio.run(main())
