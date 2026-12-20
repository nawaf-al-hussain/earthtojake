#!/usr/bin/env python3
"""Room-cap probe: the 13th player gets full:true, takes NO row, spectates;
when a slot frees (TTL expiry) the waiter is admitted. Pure HTTP — no browser.
"""
import json, os, threading, time, urllib.request

BASE = os.environ.get("MP_BASE", "https://prototype-five-pi-32.vercel.app").rstrip("/")
ROOM = f"cap-{int(time.time())}"
N = 12

def post(pid):
    body = json.dumps({"room": ROOM, "pid": pid, "name": pid, "color": "ffb547",
        "s": {"p": [10, 435, 300], "v": [0, 0, 0], "yaw": 0, "run": 0, "m": "ground"}}).encode()
    req = urllib.request.Request(f"{BASE}/api/mp", data=body, headers={"content-type": "application/json"})
    return json.load(urllib.request.urlopen(req, timeout=15))

def roster():
    try:
        return json.load(urllib.request.urlopen(f"{BASE}/api/mp?room={ROOM}", timeout=15))["players"]
    except Exception:
        return []

def main():
    flags = {f"capP{i}": [True] for i in range(N)}
    def poller(pid):
        while flags[pid][0]:
            try: post(pid)
            except Exception: pass
            time.sleep(0.7)
    for pid in flags:
        threading.Thread(target=poller, args=(pid,), daemon=True).start()
    time.sleep(3)
    pids = lambda rows: [p["pid"] for p in rows]

    r = post("capX")
    rows = roster()
    ok1 = r.get("full") is True and len(rows) == N and "capX" not in pids(rows)
    print(f"PHASE1 13th rejected: full={r.get('full')} roster={len(rows)} waiter_absent={'capX' not in pids(rows)}")

    ok2 = len(r.get("players", [])) == N
    print(f"PHASE2 waiter spectates: incumbents_in_full_response={len(r.get('players', []))}")

    flags["capP0"][0] = False  # free a slot; row expires after the 12 s TTL
    time.sleep(13.5)
    r = post("capX")
    ok3 = r.get("full") is not True and len(r.get("players", [])) == N - 1
    print(f"PHASE3 slot freed -> admitted: full={r.get('full')} players={len(r.get('players', []))} (capP0 expired)")

    time.sleep(1.5)
    for pid in flags: flags[pid][0] = False
    time.sleep(1)
    print("CAP TEST:", "PASS" if (ok1 and ok2 and ok3) else "FAIL", f"(reject={ok1} spectate={ok2} admit={ok3})")

main()
