#!/usr/bin/env python3
"""Headless visual validation of the verbatim original page.

Waits for the original boot to finish (the loader element #dawn gains the
`ready` class), then screenshots. Usage:
    python3 tools/validate_original.py [url] [screenshot] [actions]
Actions:
    idle      — screenshot right after load (default; original spawn view)
    keys      — hold W/D + Space + E swing, two screenshots (move + swing)
"""
import asyncio, sys
from playwright.async_api import async_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:4199/"
OUT = sys.argv[2] if len(sys.argv) > 2 else "/tmp/original.png"
ACTIONS = sys.argv[3] if len(sys.argv) > 3 else "idle"

async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True, args=[
            "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
            "--disable-frame-rate-limit",
        ])
        ctx = await browser.new_context(viewport={"width": 800, "height": 450})
        page = await ctx.new_page()
        msgs = []
        page.on("console", lambda m: msgs.append(f"{m.type}: {m.text[:220]}"))
        page.on("pageerror", lambda e: msgs.append(f"PAGEERROR: {str(e)[:300]}"))
        await page.goto(URL, wait_until="domcontentloaded", timeout=60000)
        ready = False
        try:
            await page.wait_for_selector("#dawn.ready", timeout=240000)
            ready = True
        except Exception:
            pass
        # let the game render a few frames after the intro
        await page.wait_for_timeout(ACTIONS == "idle" and 2500 or 800)
        if ACTIONS == "keys":
            await page.focus("#scene")
            for key, t in [("w", 1500), ("d", 800)]:
                await page.keyboard.down(key); await page.wait_for_timeout(t); await page.keyboard.up(key)
            await page.keyboard.press("Space"); await page.wait_for_timeout(700)
            await page.keyboard.down("e"); await page.wait_for_timeout(2400)
            try:
                await page.screenshot(path=OUT.replace(".png", "-swing.png"), timeout=90000)
            except Exception as e:
                print("swing screenshot failed:", str(e)[:80])
            await page.keyboard.up("e"); await page.wait_for_timeout(1500)
        with open(OUT.replace(".png", "-console.txt"), "w") as f:
            f.write(("\n".join(msgs) or "(no console output)") + f"\n[ready={ready}]")
        # pause the game (stops the render loop) so the main thread can serve
        # the compositor for a screenshot; Escape opens the original pause menu
        try:
            await page.focus("#scene")
            await page.keyboard.press("Escape")
            await page.wait_for_timeout(1200)
        except Exception:
            pass
        try:
            await page.screenshot(path=OUT, timeout=60000, animations="disabled")
        except Exception:
            # fallback: raw CDP capture without waiting for fonts
            try:
                cdp = await ctx.new_cdp_session(page)
                shot = await cdp.send("Page.captureScreenshot", {"format": "png"})
                import base64
                with open(OUT, "wb") as fh:
                    fh.write(base64.b64decode(shot["data"]))
            except Exception as e:
                print("final screenshot failed:", str(e)[:100])
        errs = [m for m in msgs if "error" in m.lower() or "PAGEERROR" in m]
        print("ready:", ready, "| console errors:", len(errs))
        for e in errs[:8]:
            print("  ", e[:220])
        await browser.close()

asyncio.run(main())
