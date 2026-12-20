#!/usr/bin/env python3
"""Game-realistic latency: two players ticking continuously at the ping-pong
cadence for 30 s. Reports the steady-state RTT distribution (warm pool),
which is what the in-game snapshot cadence actually is."""
import http.client, json, os, statistics, time

BASE = os.environ.get("MP_BASE", "prototype-five-pi-32.vercel.app").rstrip("/")
room = "warm-" + os.urandom(3).hex()
pids = ["warmA-" + os.urandom(2).hex(), "warmB-" + os.urandom(2).hex()]

def tick(conn, pid, i):
    body = json.dumps({
        "room": room, "pid": pid, "name": pid[:4], "color": "e85d4a",
        "s": {"p": [10.0 + i * 0.1, 20.0, 30.0], "v": [1.0, 0.0, 0.0], "yaw": 1.0, "run": 0.0,
              "m": "ground", "a": None, "h": 0, "tn": 0, "dv": 0, "cl": 0, "td": 99},
    })
    t0 = time.perf_counter()
    conn.request("POST", "/api/mp", body=body, headers={"content-type": "application/json"})
    r = conn.getresponse()
    r.read()
    return (time.perf_counter() - t0) * 1000.0, r.status

def s(a):
    if not a: return "n/a"
    a = sorted(a)
    return f"min {a[0]:5.0f} | p10 {a[int(len(a)*.10)]:5.0f} | med {statistics.median(a):5.0f} | p90 {a[int(len(a)*.90)]:5.0f} | max {a[-1]:5.0f}"

# two persistent connections (two players), alternating ticks every ~130 ms
c1 = http.client.HTTPSConnection(BASE, timeout=10)
c2 = http.client.HTTPSConnection(BASE, timeout=10)
warm, steady = [], []
i = 0
t_end = time.time() + 30
while time.time() < t_end:
    for conn, pid in ((c1, pids[0]), (c2, pids[1])):
        ms, code = tick(conn, pid, i)
        if code == 200:
            (warm if i < 40 else steady).append(ms)
        i += 1
    time.sleep(0.13)
print(f"cold/warmup window (first 40 ticks):  {s(warm)}")
print(f"STEADY STATE (2 players @ ~130ms):    {s(steady)}")
print(f"steedy median = the in-game snapshot cadence on this link")
