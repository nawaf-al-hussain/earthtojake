#!/usr/bin/env python3
"""Measure the production /api/mp round trip exactly like the game client:
ping-pong cadence (one request in flight), 40 sequential ticks.
Reports per-tick RTT, handler-side cost, and the snapshot cadence the game sees."""
import json, os, statistics, sys, time, urllib.request, urllib.error

BASE = os.environ.get("MP_BASE", "https://prototype-five-pi-32.vercel.app").rstrip("/")
room = "probe-" + os.urandom(3).hex()
pid = "probe-" + os.urandom(3).hex()

def tick(tSendSelf):
    body = json.dumps({
        "room": room, "pid": pid, "name": "probe", "color": "e85d4a",
        "s": {"p": [10.0, 20.0, 30.0], "v": [1.0, 0.0, 0.0], "yaw": 1.0, "run": 0.0,
              "m": "ground", "a": None, "h": 0, "tn": 0, "dv": 0, "cl": 0, "td": 99},
    }).encode()
    req = urllib.request.Request(BASE + "/api/mp", data=body, method="POST",
                                 headers={"content-type": "application/json"})
    t0 = time.perf_counter()
    with urllib.request.urlopen(req, timeout=10) as r:
        data = json.loads(r.read().decode())
        vid = r.headers.get("x-vercel-id", "?")
        region = vid.split("::")[0] if "::" in vid else vid
    t1 = time.perf_counter()
    return (t1 - t0) * 1000.0, data, region

# warm-up (cold start excluded from stats, but printed)
rtt, data, region = tick(0)
print(f"function region: {region}")
print(f"cold RTT: {rtt:.0f} ms  (first hit)")
first = rtt

rtts, errs = [], []
for i in range(40):
    rtt, data, _ = tick(i)
    rtts.append(rtt)
    time.sleep(0.02)  # immediate re-fire: client cadence is max(TICK, rtt)

rtts.sort()
med = statistics.median(rtts)
p95 = rtts[int(len(rtts) * 0.95) - 1]
mn, mx = rtts[0], rtts[-1]
print(f"\n40 warm ticks — RTT  min {mn:.0f} | median {med:.0f} | p95 {p95:.0f} | max {mx:.0f} ms")
stdev = statistics.stdev(rtts)
print(f"jitter (stdev): {stdev:.0f} ms")
# The game's cadence is ping-pong: one snapshot per RTT. Snapshot rate & buffer:
print(f"\n=> snapshot cadence the game sees: 1 per ~{med:.0f} ms ({1000/med:.1f} snaps/s)")
print(f"=> render buffer = 1.6x interval = {1.6*med:.0f} ms (clamped 110-320)")
print(f"=> ghost rendered ~{min(320, max(110, 1.6*med)) + med/2:.0f}+ ms behind reality (buffer + half sender RTT)")
# handler cost estimate: serverless RTT from this box minus pure network is unknown;
# but repeated same-URL hits make TCP/TLS reuse the norm, so RTT ≈ net + handler.
# Compare with a trivial endpoint (index.html) for the pure-network floor:
req = urllib.request.Request(BASE + "/?probe=netfloor", method="GET")
t0 = time.perf_counter()
urllib.request.urlopen(req, timeout=10).read()
net = (time.perf_counter() - t0) * 1000.0
print(f"\nnetwork floor (GET /): {net:.0f} ms  → handler+DB cost ≈ {med - net:.0f} ms of each tick")
