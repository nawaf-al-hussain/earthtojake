#!/usr/bin/env python3
"""Headless visual validation of the prototype (slow software GL friendly)."""
import asyncio, sys
from playwright.async_api import async_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:4173/"
OUT = sys.argv[2] if len(sys.argv) > 2 else "/tmp/proto.png"
ACTIONS = sys.argv[3] if len(sys.argv) > 3 else "none"

async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True, args=[
            "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--disable-frame-rate-limit",
        ])
        ctx = await browser.new_context(viewport={"width": 800, "height": 450})
        page = await ctx.new_page()
        msgs = []
        page.on("console", lambda m: msgs.append(f"{m.type}: {m.text[:220]}"))
        page.on("pageerror", lambda e: msgs.append(f"PAGEERROR: {str(e)[:300]}"))
        await page.goto(URL + ("&" if "?" in URL else "?") + "freeze=1", wait_until="domcontentloaded", timeout=60000)
        # wait for the app to signal the render loop has stopped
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
