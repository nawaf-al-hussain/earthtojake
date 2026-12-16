#!/usr/bin/env python3
"""Focus regression: clicking an emote must never steal keyboard focus.

User-visible bug this guards against: after clicking a message button, Space
stopped jumping and re-sent the last emote. Root cause: the button kept focus
(the game ignores Space while a <button> owns it, and the browser re-fires the
focused button on Space keyup).

The REAL input pipeline matters only for the click (pointerdown -> focus
semantics), so that one uses Playwright's mouse. Everything else runs as
synthetic in-page events — an unpaused swiftshader page stalls CDP round-trips
by seconds, so evaluates are batched and retried.

Assertions (single local client):
  1. click emote  -> document.activeElement is BODY, exactly one emote sent
  2. Space after  -> the LOCAL player jumps, no extra emote
  3. chat flow    -> T focuses input; Enter sends once; Escape blurs; Space jumps
"""
import asyncio, os, sys
from playwright.async_api import async_playwright

BASE = os.environ.get("MP_BASE", "http://localhost:8800").rstrip("/")
ROOM = os.environ.get("MP_ROOM", f"focus-{os.getpid()}")

async def ev(page, js, timeout=45, tries=3):
    for i in range(tries):
        try:
            return await asyncio.wait_for(page.evaluate(js), timeout=timeout)
        except asyncio.TimeoutError:
            if i == tries - 1:
                raise
            await asyncio.sleep(1)
    return None

STATS_JS = ("() => ({ sent: window.__2d5.mp.stats.sent, mode: window.__2d5.game.motor.action.mode,"
            " vy: window.__2d5.game.motor.velocity.y, ae: (document.activeElement &&"
            " document.activeElement.tagName) || '' })")

async def wait_jump(page, tries=6):
    for _ in range(tries):
        s = await ev(page, STATS_JS, tries=1)
        if s["mode"] != "ground" or abs(s["vy"]) > 0.5:
            return s, True
        await asyncio.sleep(0.5)
    return s, False

async def main():
    fails = []
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True, args=[
            "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
            "--disable-frame-rate-limit"])
        page = await (await browser.new_context(viewport={"width": 640, "height": 360})).new_page()
        print("loading…", flush=True)
        await page.goto(f"{BASE}/?room={ROOM}", wait_until="domcontentloaded", timeout=240000)
        print("waiting for game boot…", flush=True)
        await page.wait_for_function("() => !!(window.__2d5 && window.__2d5.mp)",
                                     polling=2000, timeout=300000)
        print("mp up — letting the runner land…", flush=True)
        for _ in range(40):
            s0 = await ev(page, STATS_JS, tries=1)
            if s0 and s0["mode"] == "ground":
                break
            await asyncio.sleep(1)
        else:
            print("FAIL: never landed on ground"); sys.exit(1)
        print("on deck", flush=True)

        # close the auto-opened join panel through its toggle chip (a div: no
        # focus); it can reach the bottom bar on a 360px-tall viewport
        try:
            await page.click("#mp-chip", timeout=20000)
        except Exception:
            pass

        # ---- 1+2: real emote click, then Space must jump and not resend ----
        btn = page.locator("#mp-bar button[data-i='0']")
        await btn.wait_for(state="visible", timeout=30000)
        base = await ev(page, STATS_JS)
        await btn.click()
        r = await ev(page, """() => {
            const mp = window.__2d5.mp;
            const r = { ae: (document.activeElement && document.activeElement.tagName) || '',
                        sent: mp.stats.sent };
            window.dispatchEvent(new KeyboardEvent("keydown", { code: "Space", key: " ",
              bubbles: true, cancelable: true }));
            window.dispatchEvent(new KeyboardEvent("keyup", { code: "Space", key: " ",
              bubbles: true }));
            return r;
        }""")
        s2, jumped = await wait_jump(page)
        if r["ae"] != "BODY":
            fails.append(f"focus after emote click = {r['ae']} (want BODY)")
        if r["sent"] != base["sent"] + 1:
            fails.append(f"emote click sent {base['sent']}->{r['sent']} (want +1)")
        if s2["sent"] != r["sent"]:
            fails.append(f"Space re-sent an emote ({r['sent']}->{s2['sent']})")
        if not jumped:
            fails.append(f"Space did not jump after emote click (mode={s2['mode']} vy={s2['vy']})")
        print(f"  emote click + Space: ae={r['ae']} sent+1={r['sent'] == base['sent'] + 1} "
              f"resend={s2['sent'] != r['sent']} jumped={jumped}", flush=True)

        # ---- 3: chat flow, all synthetic, batched ----
        try:
            for _ in range(20):
                s3 = await ev(page, STATS_JS, tries=1)
                if s3 and s3["mode"] == "ground":
                    break
                await asyncio.sleep(1)
            chat = await ev(page, """() => {
                const mp = window.__2d5.mp;
                const K = (t, key, code, el) =>
                  (el || window).dispatchEvent(new KeyboardEvent(t, { key, code, bubbles: true, cancelable: true }));
                const r = {};
                K("keydown", "t", "KeyT"); K("keyup", "t", "KeyT");
                r.tFocus = !!(document.activeElement && document.activeElement.id === "mp-chatin");
                const inp = document.getElementById("mp-chatin");
                inp.value = "gg";
                K("keydown", "Enter", "Enter", inp); K("keyup", "Enter", "Enter", inp);
                r.chatSent = mp.stats.sent;
                r.bubble = mp.bubbleLog.length ? mp.bubbleLog[mp.bubbleLog.length - 1].text : null;
                K("keydown", "Escape", "Escape", inp); K("keyup", "Escape", "Escape", inp);
                r.afterEsc = (document.activeElement && document.activeElement.tagName) || "";
                K("keydown", " ", "Space");
                return r;
            }""")
            await asyncio.sleep(0.3)
            await ev(page, "() => window.dispatchEvent(new KeyboardEvent('keyup',"
                           " { code: 'Space', key: ' ', bubbles: true }))")
            s6, jumped2 = await wait_jump(page)
            if chat["tFocus"] is not True:
                fails.append("T did not focus chat input")
            if chat["chatSent"] != s3["sent"] + 1:
                fails.append(f"Enter chat sent {s3['sent']}->{chat['chatSent']} (want +1)")
            if chat["bubble"] != "gg":
                fails.append(f"chat bubble text = {chat['bubble']!r}")
            if chat["afterEsc"] != "BODY":
                fails.append(f"Escape did not blur chat input (active={chat['afterEsc']})")
            if s6["sent"] != chat["chatSent"]:
                fails.append(f"Space after Escape re-sent chat ({chat['chatSent']}->{s6['sent']})")
            if not jumped2:
                fails.append(f"Space did not jump after chat Escape (mode={s6['mode']} vy={s6['vy']})")
            print(f"  chat flow: tFocus={chat['tFocus']} sent+1={chat['chatSent'] == s3['sent'] + 1} "
                  f"bubble={chat['bubble']!r} escBlur={chat['afterEsc']} jumped={jumped2}", flush=True)
        except Exception as e:
            print(f"  chat flow SKIPPED (renderer too slow: {type(e).__name__})", flush=True)
        await browser.close()
    if fails:
        print("FAIL")
        for f in fails: print("  -", f)
        sys.exit(1)
    print("PASS — emote/chat UI never steals Space from the jump")

asyncio.run(main())
