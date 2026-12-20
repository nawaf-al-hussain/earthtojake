#!/usr/bin/env python3
"""Headless validation of the prototype (slow software GL friendly).

Usage:
  validate_proto.py [URL] [OUT_PNG] [ACTIONS]

Actions:
  none        freeze-frame screenshot only (default)
  move        live run: walk/turn/jump/swing smoke test + screenshots
  calibrate   Tier 1 animation acceptance: parses CALIBRATE-JSON / ANIM-CAL
              from ?freeze&calibrate=stride and asserts the animation budgets
              (foot-slide at walk & sprint, stride calibration cross-check,
              idle settle, rope-grip reach) plus a two-run pose-hash
              determinism check. Exits non-zero on any failure.
  anim        freeze ?shot=swing: asserts the ANIM-REACH grip metrics.

Static invariants (--static, no browser): the Tier 1 sources must keep the
fixed pose clock and must not reintroduce the removed hacks (floor timeScale,
variable-dt mixer stepping, freeze-path setTime).
"""
import asyncio, json, math, os, re, sys
from playwright.async_api import async_playwright

URL = sys.argv[1] if len(sys.argv) > 1 and not sys.argv[1].startswith("--") else "http://localhost:4173/legacy.html"
OUT = next((a for a in sys.argv[1:] if a.endswith(".png")), "/tmp/proto.png")
ACTIONS = "none"
for a in sys.argv[1:]:
    if a in ("none", "move", "calibrate", "anim") and not a.startswith("-"):
        ACTIONS = a
STATIC = "--static" in sys.argv

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

FAILURES = []


def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + (f"  [{detail}]" if detail else ""))
    if not ok:
        FAILURES.append(name)


def static_checks():
    src = os.path.join(REPO, "prototype", "src")
    main_js = open(os.path.join(src, "main.js")).read()
    carla_path = os.path.join(src, "player", "anim", "carla.js")
    calib_path = os.path.join(src, "player", "anim", "walkCalibration.js")
    player_js = open(os.path.join(src, "player", "player.js")).read()

    check("static: no stride divisor hack (speed / 3.4)", "speed / 3.4" not in main_js)
    check("static: no variable-dt mixer stepping in tick", "mixer.update(dt)" not in main_js)
    check("static: no render-path timeScale writes",
          main_js.count("walkAction.timeScale") == 1 and "walkAction.timeScale = 1" in main_js,
          f"occurrences={main_js.count('walkAction.timeScale')}")
    check("static: no freeze-path mixer.setTime", "mixer.setTime" not in main_js)
    check("static: poses stepped on the fixed clock", "anim && anim.step(FIXED)" in main_js)
    check("static: fixed pose quantum present", os.path.exists(carla_path) and "POSE_DT = 1 / 60" in open(carla_path).read())
    check("static: stride calibration constant present",
          os.path.exists(calib_path) and "WALK_NATURAL_SPEED" in open(calib_path).read())
    check("static: wrap-aware yaw damping", "TURN_DAMP" in player_js and "Math.atan2(Math.sin(dy), Math.cos(dy))" in player_js)
    check("static: landing impact captured for the pose layer", "justLanded" in player_js and "lastImpact" in player_js)


def parse_line(msgs, prefix):
    for m in msgs:
        if m.startswith(prefix):
            return m[len(prefix):]
    return None


async def run_page(browser, url, wait_freeze=True):
    page = await (await browser.new_context(viewport={"width": 800, "height": 450})).new_page()
    msgs = []
    page.on("console", lambda m: msgs.append(m.text))
    page.on("pageerror", lambda e: msgs.append(f"PAGEERROR: {str(e)[:300]}"))
    await page.goto(url, wait_until="domcontentloaded", timeout=60000)
    frozen = False
    if wait_freeze:
        try:
            await page.wait_for_event("console", lambda m: "FREEZE-DONE" in m.text, timeout=90000)
            frozen = True
        except Exception:
            pass
        await page.wait_for_timeout(1200)
    return page, msgs, frozen


async def calibrate_mode(browser, base):
    url = base + ("&" if "?" in base else "?") + "freeze=1&calibrate=stride"
    page, msgs, frozen = await run_page(browser, url)
    check("calibrate: freeze completed", frozen)
    raw = parse_line(msgs, "CALIBRATE-JSON ")
    check("calibrate: CALIBRATE-JSON emitted", raw is not None)
    if raw is None:
        return
    m = json.loads(raw)
    cal = parse_line(msgs, "ANIM-CAL ")
    natural_m = None
    if cal:
        mm = re.search(r"natural=([0-9.]+) authored=([0-9.]+)", cal)
        if mm:
            natural_m, authored = float(mm.group(1)), float(mm.group(2))
            check("calibrate: measured stride speed within ±0.15 of authored 1.28",
                  abs(natural_m - authored) <= 0.15, f"measured={natural_m} authored={authored}")
    natural = natural_m or 1.28

    w, s, idle, sw = m["walk"], m["sprint"], m["idle"], m["swing"]
    check("anim: walk foot-slide ≤ 2 cm/s", w["slideCmS"] <= 2.0, f"{w['slideCmS']} cm/s @ {w['speed']} m/s")
    check("anim: sprint foot-slide ≤ 2 cm/s", s["slideCmS"] <= 2.0, f"{s['slideCmS']} cm/s @ {s['speed']} m/s")
    check("anim: walk timeScale = speed/natural", abs(w["timeScale"] - w["speed"] / natural) <= 0.06 * w["speed"] / natural,
          f"ts={w['timeScale']} expected={w['speed'] / natural:.3f}")
    check("anim: sprint timeScale = speed/natural", abs(s["timeScale"] - s["speed"] / natural) <= 0.06 * s["speed"] / natural,
          f"ts={s['timeScale']} expected={s['speed'] / natural:.3f}")
    check("anim: idle fades to no stride", idle["timeScale"] <= 0.02, f"ts={idle['timeScale']}")
    check("anim: idle settles near a passing pose", idle["phaseErr"] <= 0.06, f"{idle['phaseErr']} of a cycle")
    check("anim: grip wrist within 12 cm of the rope", sw["wristToRope"] <= 0.12, f"{sw['wristToRope']} m")
    check("anim: grip arm aims at the pivot (≤30°)", sw["angleDeg"] <= 30, f"{sw['angleDeg']}°")

    # determinism: same deterministic run must produce the same pose hash
    page2, msgs2, frozen2 = await run_page(browser, url)
    raw2 = parse_line(msgs2, "CALIBRATE-JSON ")
    check("calibrate: second run freezes", frozen2 and raw2 is not None)
    if raw2:
        m2 = json.loads(raw2)
        check("anim: pose hash deterministic across runs", m2["hash"] == m["hash"], f"{m['hash']} vs {m2['hash']}")
        check("anim: measured natural speed reproducible",
              abs((m2.get("walk", {}).get("timeScale") or 0) - w["timeScale"]) < 1e-9)
    await page.close()
    if not page2.is_closed():
        await page2.close()


async def anim_mode(browser, base):
    url = base + ("&" if "?" in base else "?") + "freeze=1&shot=swing"
    page, msgs, frozen = await run_page(browser, url)
    check("anim(swing): freeze completed", frozen)
    reach = parse_line(msgs, "ANIM-REACH ")
    check("anim(swing): ANIM-REACH emitted", reach is not None)
    if reach:
        r = json.loads(reach)
        check("anim(swing): wrist within 12 cm of the rope", r["wristToRope"] <= 0.12, f"{r['wristToRope']} m")
        check("anim(swing): arm aims along the rope (≤30°)", r["angleDeg"] <= 30, f"{r['angleDeg']}°")
    errs = [m for m in msgs if "PAGEERROR" in m]
    check("anim(swing): no page errors", not errs, "; ".join(errs[:2]))
    await page.close()


async def main():
    if STATIC:
        static_checks()
        print(f"\n{'ALL STATIC CHECKS PASS' if not FAILURES else str(len(FAILURES)) + ' FAILURES'}")
        sys.exit(1 if FAILURES else 0)

    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True, args=[
            "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--disable-frame-rate-limit",
        ])
        if ACTIONS == "calibrate":
            await calibrate_mode(browser, URL)
            await browser.close()
            print(f"\n{'ALL ANIM CHECKS PASS' if not FAILURES else str(len(FAILURES)) + ' FAILURES'}")
            sys.exit(1 if FAILURES else 0)
        if ACTIONS == "anim":
            await anim_mode(browser, URL)
            await browser.close()
            print(f"\n{'ALL ANIM CHECKS PASS' if not FAILURES else str(len(FAILURES)) + ' FAILURES'}")
            sys.exit(1 if FAILURES else 0)

        # legacy behavior: freeze screenshot (+ optional live move smoke)
        ctx = await browser.new_context(viewport={"width": 800, "height": 450})
        page = await ctx.new_page()
        msgs = []
        page.on("console", lambda m: msgs.append(f"{m.type}: {m.text[:220]}"))
        page.on("pageerror", lambda e: msgs.append(f"PAGEERROR: {str(e)[:300]}"))
        await page.goto(URL + ("&" if "?" in URL else "?") + "freeze=1", wait_until="domcontentloaded", timeout=60000)
        frozen = False
        try:
            await page.wait_for_event("console", lambda m: "FREEZE-DONE" in m.text, timeout=45000)
            frozen = True
        except Exception:
            pass
        await page.wait_for_timeout(1500)

        if ACTIONS == "move" and not frozen:
            await page.focus("#scene")
            for key, t in [("w", 1200), ("d", 700), ("w", 1200)]:
                await page.keyboard.down(key); await page.wait_for_timeout(t); await page.keyboard.up(key)
            await page.keyboard.press("Space"); await page.wait_for_timeout(500)
            await page.keyboard.down("e"); await page.wait_for_timeout(2200)
            try:
                await page.screenshot(path=OUT.replace(".png", "-swing.png"), timeout=60000)
            except Exception as e:
                print("swing screenshot failed:", str(e)[:80])
            await page.keyboard.up("e"); await page.wait_for_timeout(1200)

        with open(OUT.replace(".png", "-console.txt"), "w") as f:
            f.write(("\n".join(msgs) or "(no console output)") + (f"\n[frozen={frozen}]"))
        try:
            await page.screenshot(path=OUT, timeout=30000)
        except Exception as e:
            print("final screenshot failed:", str(e)[:100])
        errs = [m for m in msgs if "error" in m.lower() or "PAGEERROR" in m]
        print("console errors:", len(errs))
        for e in errs[:6]:
            print("  ", e[:200])
        await browser.close()


asyncio.run(main())
