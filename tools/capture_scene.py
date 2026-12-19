#!/usr/bin/env python3
"""Capture 25d scene protocol via raw CDP network events."""
import asyncio, os, json, base64
from playwright.async_api import async_playwright

OUT = "/home/z/my-project/work/25d-analysis/captures"
os.makedirs(OUT, exist_ok=True)

async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True, args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        ctx = await browser.new_context(viewport={"width": 1280, "height": 720})
        page = await ctx.new_page()

        cdp = await ctx.new_cdp_session(page)
        await cdp.send("Network.enable")
        bodies = {}   # requestId -> {url, postData}
        results = []

        def on_request(req):
            url = req.get("url", "")
            if "/scene/" in url:
                bodies[req["requestId"]] = {
                    "url": url,
                    "postData_b64": (req.get("postData") or ""),
                    "has_post": bool(req.get("hasPostData")),
                }
        cdp.on("Network.requestWillBeSent", on_request)

        def on_response(resp):
            url = resp.get("url", "")
            if "/scene/" in url:
                rid = resp["requestId"]
                if rid in bodies:
                    bodies[rid]["status"] = resp.get("status")
                    bodies[rid]["mime"] = resp.get("mimeType")
                    bodies[rid]["res_len"] = resp.get("encodedDataLength")
        cdp.on("Network.responseReceived", on_response)

        async def on_finished(params):
            rid = params.get("requestId")
            if rid in bodies:
                info = bodies[rid]
                try:
                    rb = await cdp.send("Network.getResponseBody", {"requestId": rid})
                    data = rb.get("body", "")
                    if rb.get("base64Encoded"):
                        raw = base64.b64decode(data)
                    else:
                        raw = data.encode()
                    sid = info["url"].rsplit("/", 1)[-1]
                    fn = "".join(c for c in sid if c.isalnum() or c in "-_")[:40]
                    n = len([r for r in results if r["url"] == info["url"]])
                    with open(f"{OUT}/res-{fn}-{n}.bin", "wb") as f:
                        f.write(raw)
                    info["res_bytes"] = len(raw)
                except Exception as e:
                    info["res_error"] = str(e)[:200]
                results.append(info)
                with open(f"{OUT}/meta.json", "w") as f:
                    json.dump(results, f, indent=2)
        cdp.on("Network.loadingFinished", on_finished)

        console_msgs = []
        page.on("console", lambda m: console_msgs.append(f"{m.type}: {m.text[:200]}"))
        page.on("pageerror", lambda e: console_msgs.append(f"PAGEERROR: {str(e)[:300]}"))

        await page.goto("https://25d.earthtojake.com/", wait_until="domcontentloaded", timeout=60000)
        await page.wait_for_timeout(15000)

        await page.focus("#scene")
        for key, t in [("w", 2000), ("a", 1500), ("s", 1500), ("d", 1500)]:
            await page.keyboard.down(key)
            await page.wait_for_timeout(t)
            await page.keyboard.up(key)
        await page.keyboard.press("Space")
        await page.wait_for_timeout(1500)
        await page.keyboard.down("Shift"); await page.keyboard.down("w")
        await page.wait_for_timeout(2500)
        await page.keyboard.up("w"); await page.keyboard.up("Shift")
        await page.keyboard.down("e")
        await page.wait_for_timeout(2500)
        await page.keyboard.up("e")
        await page.wait_for_timeout(2000)

        with open(f"{OUT}/console.log", "w") as f:
            f.write("\n".join(console_msgs))
        with open(f"{OUT}/meta.json", "w") as f:
            json.dump(results, f, indent=2)
        await page.screenshot(path=f"{OUT}/game-final.png")
        print(json.dumps([{k: v for k, v in r.items() if k != "postData_b64"} for r in results], indent=2))
        print("console:", len(console_msgs))
        await browser.close()

asyncio.run(main())
