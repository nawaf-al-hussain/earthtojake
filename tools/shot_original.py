#!/usr/bin/env python3
"""Screenshot the verbatim original page via raw CDP capture (no font wait,
no pause needed — grabs the live compositor frame).

Usage: python3 tools/shot_original.py [url] [out.png] [--keys]
"""
import asyncio, base64, sys
from playwright.async_api import async_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:4199/"
OUT = sys.argv[2] if len(sys.argv) > 2 else "/tmp/original.png"
KEYS = "--keys" in sys.argv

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
            await page.wait_for_selector("#dawn.ready", timeout=300000)
            ready = True
        except Exception:
            pass
        await page.wait_for_timeout(2000)
        if KEYS:
            await page.focus("#scene")
            for key, t in [("w", 1600), ("d", 900)]:
                await page.keyboard.down(key); await page.wait_for_timeout(t); await page.keyboard.up(key)
            await page.keyboard.press("Space"); await page.wait_for_timeout(800)
            await page.keyboard.down("e"); await page.wait_for_timeout(2600)
            cdp = await ctx.new_cdp_session(page)
            shot = await cdp.send("Page.captureScreenshot", {"format": "png"})
            with open(OUT.replace(".png", "-swing.png"), "wb") as f:
                f.write(base64.b64decode(shot["data"]))
            await page.keyboard.up("e"); await page.wait_for_timeout(1600)
        errs = [m for m in msgs if "error" in m.lower() or "PAGEERROR" in m]
        cdp = await ctx.new_cdp_session(page)
        try:
            shot = await cdp.send("Page.captureScreenshot", {"format": "png"})
            with open(OUT, "wb") as f:
                f.write(base64.b64decode(shot["data"]))
            print("cdp capture ok")
        except Exception as e:
            print("cdp capture failed:", str(e)[:120])
        with open(OUT.replace(".png", "-console.txt"), "w") as f:
            f.write(("\n".join(msgs) or "(no console output)") + f"\n[ready={ready}]")
        print("ready:", ready, "| console errors:", len(errs))
        for e in errs[:8]:
            print("  ", e[:220])
        await browser.close()

asyncio.run(main())
