#!/usr/bin/env python3
"""Capture the DECRYPTED scene buffer of 25d by hooking crypto.subtle.decrypt in-page."""
import asyncio, os, json
from playwright.async_api import async_playwright

OUT = "/home/z/my-project/work/25d-analysis/decrypted"
os.makedirs(OUT, exist_ok=True)

HOOK = """
(() => {
  window.__dec = [];
  const os = crypto.subtle.decrypt.bind(crypto.subtle);
  crypto.subtle.decrypt = async function(alg, key, data) {
    const pt = await os(alg, key, data);
    try {
      window.__dec.push({
        alg: JSON.stringify({name: alg.name, iv: Array.from(new Uint8Array(alg.iv||[])).slice(0,4),
          addl: new TextDecoder().decode(alg.additionalData||new Uint8Array(0)).slice(0,120)}),
        len: pt.byteLength,
        head: Array.from(new Uint8Array(pt.slice(0,32))),
      });
    } catch(e) {}
    if (pt.byteLength > 100000) window.__bigdec = window.__bigdec || [];
    // stash plaintext for the automation side
    if (pt.byteLength > 100000) {
      window.__decbuf = window.__decbuf || [];
      window.__decbuf.push(pt);
    }
    return pt;
  };
  const oib = createImageBitmap.bind(window);
  window.createImageBitmap = async function(src, opts) {
    const bmp = await oib(src, opts);
    try { window.__imgbits = (window.__imgbits||[]).concat([{w: bmp.width, h: bmp.height}]); } catch(e) {}
    return bmp;
  };
  return 'hooks installed';
})()
"""

async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True, args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        ctx = await browser.new_context(viewport={"width": 1280, "height": 720})
        # strip webdriver flag
        await ctx.add_init_script("Object.defineProperty(navigator, 'webdriver', {get: () => undefined})")
        page = await ctx.new_page()
        console_msgs = []
        page.on("console", lambda m: console_msgs.append(f"{m.type}: {m.text[:150]}"))
        page.on("pageerror", lambda e: console_msgs.append(f"PAGEERROR: {str(e)[:200]}"))

        await page.goto("https://25d.earthtojake.com/", wait_until="domcontentloaded", timeout=60000)
        await page.evaluate(HOOK)
        # trigger scene load by focusing + a keypress (scene may load on interaction) — else wait for auto-load
        await page.wait_for_timeout(10000)
        await page.focus("#scene")
        await page.keyboard.press("w"); await page.wait_for_timeout(500); await page.keyboard.up("w")
        await page.wait_for_timeout(15000)

        info = await page.evaluate("JSON.stringify({dec: window.__dec||[], img: window.__imgbits||[], n: (window.__decbuf||[]).length})")
        print("INFO:", info)

        # Pull each big plaintext buffer out as base64
        bufs = await page.evaluate("""async () => {
            const out = [];
            for (const b of (window.__decbuf||[])) {
              const u8 = new Uint8Array(b);
              let s = '';
              const CH = 32768;
              for (let i=0;i<u8.length;i+=CH) s += String.fromCharCode.apply(null, u8.subarray(i, i+CH));
              out.push(btoa(s));
            }
            return out;
        }""")
        for i, b64 in enumerate(bufs):
            import base64
            raw = base64.b64decode(b64)
            with open(f"{OUT}/scene-plain-{i}.bin", "wb") as f:
                f.write(raw)
            print(f"saved scene-plain-{i}.bin: {len(raw)} bytes")

        with open(f"{OUT}/console.log", "w") as f:
            f.write("\n".join(console_msgs))
        await page.screenshot(path=f"{OUT}/game.png")
        await browser.close()

asyncio.run(main())
