#!/usr/bin/env python3
"""Sample cityShapes entries to debug the roof filter."""
import asyncio, sys, json
from playwright.async_api import async_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:4199/"

async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True, args=[
            "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
        ])
        ctx = await browser.new_context(viewport={"width": 400, "height": 225})
        page = await ctx.new_page()
        await page.goto(URL, wait_until="domcontentloaded", timeout=60000)
        try:
            await page.wait_for_selector("#dawn.ready", timeout=420000)
        except Exception:
            print("boot not ready")
        await page.wait_for_timeout(1500)
        stats = await page.evaluate("""() => {
            const s = window.__2d5?.cityShapes || [];
            const tags = {};
            let withY = 0, maxTop = -1, inRange = 0;
            for (const o of s) {
                tags[o.tag] = (tags[o.tag] || 0) + 1;
                if (typeof o.y === 'number') withY++;
                const top = (typeof o.y === 'number' && typeof o.h === 'number') ? o.y + o.h * 0.5 : -1;
                if (top > maxTop) maxTop = top;
                if (top >= 44 && top <= 320) inRange++;
            }
            const sample = s.filter(o => o.tag === 'building').slice(0, 3).map(o => ({x:o.x,y:o.y,z:o.z,w:o.w,h:o.h,d:o.d,top:o.y+o.h*0.5}));
            return { total: s.length, tags, withY, maxTop, inRange, sample };
        }""")
        print(json.dumps(stats, indent=1)[:1600])
        await browser.close()

asyncio.run(main())
