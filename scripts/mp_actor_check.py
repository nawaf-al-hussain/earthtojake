#!/usr/bin/env python3
"""Actor-fidelity check — two headless clients, one room.

Verifies the new ghost pipeline end to end:
  1. the bundle hook is live (window.__2d5.makeActor is a function);
  2. ghosts are REAL actors (mp.actors > 0, 88-bone skeleton, position parity);
  3. screenshots for visual pose checks:
       a. ghost standing near the viewer (idle/breath),
       b. ghost mid-RUN (the other client holds KeyW),
       c. ghost in SWING pose with its rope (?mppose=swing forces the mode
          and draws the wrist->anchor ribbon);
  4. no page errors anywhere (the actor factory runs game code — a crash
     here would poison the local player too).

Reuses the validator's hard-won sequencing (separate browser processes,
pause-via-game-state, preserveDrawingBuffer + wrapped rAF captures)."""
import asyncio, base64, json, subprocess, sys, time
from playwright.async_api import async_playwright

args = sys.argv[1:]
base = None
room = "actor-check"
if "--url" in args:
    base = args[args.index("--url") + 1].rstrip("/")
if "--room" in args:
    room = args[args.index("--room") + 1]
PORT = 8801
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

GHOST_STATE = """
() => {
  const mp = window.__2d5.mp;
  if (!mp) return null;
  return {
    makeActor: typeof window.__2d5.makeActor,
    actors: mp.actors,
    ghosts: [...mp.ghosts.values()].map(g => ({
      name: g.name, mode: g.mode, hasAct: !!g.act,
      rope: !!(g.rope && g.rope.mesh && g.rope.mesh.visible),
      p: [ +g.group.position.x.toFixed(1), +g.group.position.y.toFixed(1), +g.group.position.z.toFixed(1) ],
      hasTag: !!g.tag, snaps: g.buf.length, bones: g.bones.length,
    })),
    self: mp.self,
    renderDelay: mp.renderDelay, ping: mp.ping,
  };
}
"""

async def boot(page, tag, url):
    t0 = time.time()
    await page.goto(url, wait_until="domcontentloaded", timeout=90000)
    await page.wait_for_selector("#dawn.ready", state="attached", timeout=300000)
    mp_ok = False
    chip = None
    for _ in range(120):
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
    for _ in range(25):
        await page.wait_for_timeout(1000)
        shot = await page.evaluate("() => window.__mpShot")
        if shot:
            break
    if shot and shot.startswith("data:image/png;base64,"):
        raw = base64.b64decode(shot.split(",", 1)[1])
        open(path, "wb").write(raw)
        print(f"  captured {path} ({len(raw)//1024} KB)")
        return True
    print("  capture failed:", str(shot)[:100])
    return False

async def wait_ghost(page, tag, n=40):
    for _ in range(n):
        st = await page.evaluate(GHOST_STATE)
        if st and st["actors"] >= 1 and st["ghosts"]:
            return st
        await page.wait_for_timeout(2000)
    print(f"  [{tag}] no actor ghost after {n} polls")
    return st

def errsC_check(errs):
    return errs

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
            browserA = await p.chromium.launch(**launch)
            browserB = await p.chromium.launch(**launch)

            ctxA = await browserA.new_context(viewport={"width": 800, "height": 450})
            await ctxA.add_init_script(PRESERVE)
            await ctxA.add_init_script(ident_script("Nova", "e85d4a", "ac000001"))
            pa = await ctxA.new_page()
            errsA = []
            pa.on("pageerror", lambda e: errsA.append(str(e)[:200]))

            print("booting A…")
            assert await boot(pa, "A", URL), "A failed to boot"
            await pa.evaluate("() => { window.__2d5.game.state.paused = true; }")

            ctxB = await browserB.new_context(viewport={"width": 640, "height": 360})
            await ctxB.add_init_script(PRESERVE)
            await ctxB.add_init_script(ident_script("Kestrel", "5aa2e8", "ac000002"))
            pb = await ctxB.new_page()
            errsB = []
            pb.on("pageerror", lambda e: errsB.append(str(e)[:200]))
            print("booting B… (A paused through the game's own state)")
            assert await boot(pb, "B", URL), "B failed to boot"
            await pb.wait_for_timeout(2500)

            # B teleports near A's spawn; the pad's collision doesn't extend to
            # that x, so B drops to a lower roof (~y 430) and settles there.
            # Rather than guessing pad geometry, we then teleport A NEXT TO B's
            # settled spot — the camera follows, and the ghost is dead-center
            # in frame on solid ground.
            settled = None
            await pb.evaluate("() => { window.__2d5.game.motor.position.set(96.5, 460.9, 294.8); }")
            for _ in range(20):
                await pb.wait_for_timeout(1000)
                settled = await pb.evaluate(
                    "() => { const m = window.__2d5.game.motor; return {"
                    "p: [+m.position.x.toFixed(1), +m.position.y.toFixed(1), +m.position.z.toFixed(1)],"
                    "v: [+m.velocity.x.toFixed(1), +m.velocity.y.toFixed(1), +m.velocity.z.toFixed(1)],"
                    "m: m.action.mode }; }")
                if settled["m"] == "ground" and abs(settled["v"][1]) < 0.5:
                    break
            print("B settled:", json.dumps(settled))
            assert settled["m"] == "ground", "B never settled"
            bp = settled["p"]
            a_ok = False
            await pa.evaluate("() => { window.__2d5.game.state.paused = false; }")
            for dxz in ((-1.4, -0.6), (1.4, 0.6), (-0.6, 1.4)):
                await pa.evaluate(
                    f"() => {{ window.__2d5.game.motor.position.set({bp[0] + dxz[0]}, {bp[1] + 1.5}, {bp[2] + dxz[1]}); }}")
                pa_state = None
                for _ in range(20):
                    await pa.wait_for_timeout(1000)
                    pa_state = await pa.evaluate(
                        "() => { const m = window.__2d5.game.motor; return {"
                        "p: [+m.position.x.toFixed(1), +m.position.y.toFixed(1), +m.position.z.toFixed(1)],"
                        "m: m.action.mode, v: +m.velocity.y.toFixed(1) }; }")
                    if pa_state["m"] == "ground" and abs(pa_state["v"]) < 0.5:
                        break
                print("A re-settled:", json.dumps(pa_state))
                if pa_state["m"] == "ground" and abs(pa_state["p"][1] - bp[1]) < 8:
                    a_ok = True
                    break
            assert a_ok, "A could not settle next to B"
            await pa.evaluate("() => { window.__2d5.game.state.paused = true; }")
            await pb.evaluate("() => { window.__2d5.game.state.paused = true; }")
            await pa.wait_for_timeout(3000)

            ra = await wait_ghost(pa, "A")
            rb = await wait_ghost(pb, "B")
            print("A state:", json.dumps({k: v for k, v in ra.items() if k != 'self'}))
            print("B state:", json.dumps({k: v for k, v in rb.items() if k != 'self'}))

            assert ra["makeActor"] == "function", "bundle hook missing on A"
            assert rb["makeActor"] == "function", "bundle hook missing on B"
            assert ra["actors"] >= 1 and rb["actors"] >= 1, "ghosts are not real actors"
            gA, gB = ra["ghosts"][0], rb["ghosts"][0]
            assert gA["hasAct"] and gB["hasAct"], "ghost actor missing"
            assert gA["bones"] == 88 and gB["bones"] == 88, "ghost skeleton incomplete"
            def near(p_, q, tol=2.5):
                return all(abs(x - y) <= tol for x, y in zip(p_, q))
            assert near(gA["p"], rb["self"]["p"]), f"A's ghost {gA['p']} != B self {rb['self']['p']}"
            assert near(gB["p"], ra["self"]["p"]), f"B's ghost {gB['p']} != A self {ra['self']['p']}"
            assert not errsA, f"pageerrors A: {errsA[:4]}"
            assert not errsB, f"pageerrors B: {errsB[:4]}"
            print("actor parity: OK — real 88-bone actors, positions match, no page errors")

            # --- capture 1: ghost standing near A (idle/breath) ---
            await pb.evaluate("() => { window.__2d5.game.state.paused = true; }")
            await pa.wait_for_timeout(600)
            await capture(ctxA, pa, "/home/z/my-project/download/mp-actor-idle.png")

            # --- capture 2: B holds KeyW — A's ghost mid-run ---
            await pb.evaluate("() => { window.__2d5.game.state.paused = false; }")
            await pb.evaluate("""() => {
              const w = () => window.dispatchEvent(new KeyboardEvent('keydown', {code:'KeyW', key:'w', bubbles:true}));
              w(); window.__mpRun = setInterval(w, 250);
            }""")
            await pa.wait_for_timeout(3500)
            runinfo = await pb.evaluate(
                "() => { const m = window.__2d5.game.motor; return [m.action.mode, +m.runSpeed.toFixed(2)]; }")
            print("  B run state:", runinfo)
            await pb.evaluate("() => { window.__2d5.game.state.paused = true; }")
            await pa.wait_for_timeout(600)
            await capture(ctxA, pa, "/home/z/my-project/download/mp-actor-run.png")
            await pb.evaluate("() => { clearInterval(window.__mpRun); }")

            # --- capture 3: force swing pose at runtime — arms to a fake anchor + rope ---
            await pa.evaluate("() => { window.__2d5.mp.pose('swing'); }")
            await pa.wait_for_timeout(2500)
            st2 = await pa.evaluate(GHOST_STATE)
            swinging = [g for g in st2["ghosts"] if g["mode"] == "swing"]
            assert swinging, "forced swing mode did not reach the ghost"
            assert all(g["rope"] for g in swinging), "swing ghost has no rope ribbon"
            await pb.evaluate("() => { window.__2d5.game.state.paused = true; }")
            await pa.wait_for_timeout(600)
            await capture(ctxA, pa, "/home/z/my-project/download/mp-actor-swing.png")
            await pa.evaluate("() => { window.__2d5.mp.pose(null); }")
            assert not errsA and not errsB, f"pageerrors: A={errsA[:4]} B={errsB[:4]}"

            await ctxA.close(); await ctxB.close()
            await browserB.close(); await browserA.close()
            ok = True
    finally:
        if shim:
            shim.terminate()
    print("ACTOR CHECK:", "PASS" if ok else "FAIL")
    sys.exit(0 if ok else 1)

asyncio.run(main())
