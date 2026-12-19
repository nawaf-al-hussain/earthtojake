#!/usr/bin/env python3
"""Run the SHIPPED identity code in two real tabs of ONE browser on the
real origin — same localStorage (shared), separate sessionStorage (per-tab).
No game boot needed, so the shared-renderer starvation cannot interfere."""
import asyncio, json
from playwright.async_api import async_playwright

BASE = "https://prototype-five-pi-32.vercel.app"

# extracts the real block from the shipped file:
#   const store = (k) => { … } … pid = (pid + "-" + tab).slice(0, 32);
IDENT = """
async () => {
  const src = await (await fetch('/mods/mp.js')).text();
  const a = src.indexOf('const store = (k)');
  const b = src.indexOf('let me =', a);
  if (a < 0 || b < 0) return { err: 'markers not found' };
  const block = src.slice(a, b) + ' return { pid, base: store("mp-pid"), tab: window.sessionStorage.getItem("mp-tab") };';
  const fn = new Function('window', 'return (async () => { ' + block + ' })()');
  return await fn(window);
}
"""

async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        ctx = await browser.new_context()          # ONE context = shared localStorage
        r = []
        for i in (1, 2):
            page = await ctx.new_page()            # each new_page = a real new tab
            await page.goto(BASE, wait_until="domcontentloaded", timeout=60000)
            out = await page.evaluate(IDENT)
            print(f"tab{i}:", json.dumps(out))
            r.append(out)
        await browser.close()

        ok = True
        for x in r:
            if "err" in x or not x.get("pid"):
                print("FAIL: identity code did not run"); ok = False
        if ok:
            if r[0]["base"] == r[1]["base"]:
                print(f"OK  shared localStorage: both tabs use the same base identity {r[0]['base']!r}")
            else:
                print("FAIL: base identity differs (localStorage not shared?)"); ok = False
            if r[0]["tab"] != r[1]["tab"]:
                print(f"OK  per-tab sessionStorage suffixes differ: {r[0]['tab']!r} vs {r[1]['tab']!r}")
            else:
                print("FAIL: sessionStorage suffix collided"); ok = False
            if r[0]["pid"] != r[1]["pid"]:
                print(f"OK  final pids differ -> two players: {r[0]['pid']} vs {r[1]['pid']}")
            else:
                print("FAIL: final pids identical — collision remains"); ok = False
        print("IDENTITY TAB-TEST:", "PASS" if ok else "FAIL")

asyncio.run(main())
