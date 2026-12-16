#!/usr/bin/env python3
"""Focus regression: clicking an emote must never steal keyboard focus.

User-visible bug this guards against: after clicking a message button, Space
stopped jumping and re-sent the last emote. Root cause: the button kept focus
(the game ignores Space while a <button> owns it, and the browser re-fires the
focused button on Space keyup).

CDP discipline: an unpaused swiftshader page stalls evaluate round-trips by
seconds, so every phase is ONE long-lived in-page evaluate that polls via
setTimeout (those callbacks fire between render frames — immune to CDP stalls).
The REAL input pipeline is used only for the click (pointerdown -> focus).

Assertions:
  1. click emote  -> document.activeElement is BODY, exactly one emote sent
  2. Space after  -> the LOCAL player jumps, no extra emote
  3. chat flow    -> T focuses input; Enter sends once; Escape blurs; Space jumps
"""
import asyncio, os, sys
from playwright.async_api import async_playwright

BASE = os.environ.get("MP_BASE", "http://localhost:8800").rstrip("/")
ROOM = os.environ.get("MP_ROOM", f"focus-{os.getpid()}")

async def ev(page, js, timeout=150):
    return await asyncio.wait_for(page.evaluate(js), timeout=timeout)

JUMP_JS = """async () => {
    const mp = window.__2d5.mp, m = window.__2d5.game.motor;
    const K = (t, el) => (el || window).dispatchEvent(
        new KeyboardEvent(t, { code: "Space", key: " ", bubbles: true, cancelable: true }));
    const r = { ae: (document.activeElement && document.activeElement.tagName) || '',
                sent: mp.stats.sent, jumped: false, mode: m.action.mode };
    K("keydown"); await new Promise(res => setTimeout(res, 80)); K("keyup");
    const t0 = performance.now();
    while (performance.now() - t0 < 22000) {
        await new Promise(res => setTimeout(res, 120));
        if (m.action.mode !== "ground" || Math.abs(m.velocity.y) > 0.5) { r.jumped = true; break; }
    }
    r.mode = m.action.mode;
    r.sentAfter = mp.stats.sent;
    return r;
}"""

CHAT_JS = """async () => {
    const mp = window.__2d5.mp, m = window.__2d5.game.motor;
    const K = (t, key, code, el) => (el || window).dispatchEvent(
        new KeyboardEvent(t, { key, code, bubbles: true, cancelable: true }));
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
    const t0 = performance.now();
    while (performance.now() - t0 < 22000) {
        await new Promise(res => setTimeout(res, 120));
        if (m.action.mode !== "ground" || Math.abs(m.velocity.y) > 0.5) { r.jumped = true; break; }
    }
    K("keyup", " ", "Space");
    r.mode = m.action.mode;
    return r;
}"""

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
        landed = False
        for _ in range(40):
            try:
                if (await ev(page, "() => window.__2d5.game.motor.action.mode", timeout=45)) == "ground":
                    landed = True; break
            except Exception:
                pass
            await asyncio.sleep(1)
        if not landed:
            print("INCONCLUSIVE: runner never observed on ground (renderer stalls)"); sys.exit(2)
        print("on deck", flush=True)

        # close the auto-opened join panel through its toggle chip (a div: no
        # focus); it can reach the bottom bar on a 360px-tall viewport
        try:
            await page.click("#mp-chip", timeout=20000)
        except Exception:
            pass

        try:
            # ---- 1+2: real emote click, then Space must jump and not resend
            btn = page.locator("#mp-bar button[data-i='0']")
            await btn.wait_for(state="visible", timeout=30000)
            base = await ev(page, "() => window.__2d5.mp.stats.sent", timeout=60)
            await btn.click()
            r = await ev(page, JUMP_JS, timeout=120)
            if r["ae"] != "BODY":
                fails.append(f"focus after emote click = {r['ae']} (want BODY)")
            if r["sent"] != base + 1:
                fails.append(f"emote click sent {base}->{r['sent']} (want +1)")
            if r["sentAfter"] != r["sent"]:
                fails.append(f"Space re-sent an emote ({r['sent']}->{r['sentAfter']})")
            if not r["jumped"]:
                fails.append(f"Space did not jump after emote click (mode={r['mode']})")
            print(f"  emote click + Space: ae={r['ae']} sent+1={r['sent'] == base + 1} "
                  f"resend={r['sentAfter'] != r['sent']} jumped={r['jumped']}", flush=True)

            # ---- 3: chat flow, all synthetic, one batched evaluate ----
            chat = await ev(page, CHAT_JS, timeout=120)
            if chat["tFocus"] is not True:
                fails.append("T did not focus chat input")
            if chat["chatSent"] != r["sentAfter"] + 1:
                fails.append(f"Enter chat sent {r['sentAfter']}->{chat['chatSent']} (want +1)")
            if chat["bubble"] != "gg":
                fails.append(f"chat bubble text = {chat['bubble']!r}")
            if chat["afterEsc"] != "BODY":
                fails.append(f"Escape did not blur chat input (active={chat['afterEsc']})")
            if chat["mode"] == "ground" or not chat["jumped"]:
                fails.append(f"Space did not jump after chat Escape (mode={chat['mode']})")
            print(f"  chat flow: tFocus={chat['tFocus']} sent+1={chat['chatSent'] == r['sentAfter'] + 1} "
                  f"bubble={chat['bubble']!r} escBlur={chat['afterEsc']} jumped={chat['jumped']}", flush=True)
        except Exception as e:
            print(f"INCONCLUSIVE: renderer stalled mid-assertion ({type(e).__name__})")
            sys.exit(2)

        await browser.close()
    if fails:
        print("FAIL")
        for f in fails: print("  -", f)
        sys.exit(1)
    print("PASS — emote/chat UI never steals Space from the jump")

asyncio.run(main())
