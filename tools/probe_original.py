#!/usr/bin/env python3
"""Probe the running game page without screenshots: waits for boot, then
dumps window.__2d5 state (engine hooks, city shape count, mod pack counts)."""
import asyncio, sys
from playwright.async_api import async_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:4199/"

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
        try:
            await page.wait_for_selector("#dawn.ready", timeout=420000)
            print("boot: ready")
        except Exception:
            print("boot: NOT ready in time")
        await page.wait_for_timeout(3000)
        state = await page.evaluate("""() => {
            const d = window.__2d5 || {};
            return {
                hasEngine: !!d.engine,
                hasGame: !!d.game,
                cityShapes: d.cityShapes ? d.cityShapes.length : -1,
                liveShapes: d.engine ? d.engine.shapes.length : -1,
                pack: d.pack || null,
                loaderLoaded: window.__2d5ModLoader?.loaded ?? null,
            };
        }""")
        print("state:", state)
        print("--- console tail ---")
        for m in msgs[-12:]:
            print(m)
        await browser.close()

asyncio.run(main())
