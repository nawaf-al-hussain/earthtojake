#!/usr/bin/env python3
"""Keep-alive probe: same HTTP/2-style persistent connection for GET floor and POST ticks,
so RTT deltas isolate the handler+DB cost. Also measures interval cadence with the
game's ping-pong discipline."""
import http.client, json, os, statistics, time

BASE = os.environ.get("MP_BASE", "prototype-five-pi-32.vercel.app").rstrip("/")
room = "probe-" + os.urandom(3).hex()
pid = "probe-" + os.urandom(3).hex()

conn = http.client.HTTPSConnection(BASE, timeout=10)

def get(path):
    t0 = time.perf_counter()
    conn.request("GET", path)
    conn.getresponse().read()
    return (time.perf_counter() - t0) * 1000.0

def tick():
    body = json.dumps({
        "room": room, "pid": pid, "name": "probe", "color": "e85d4a",
        "s": {"p": [10.0, 20.0, 30.0], "v": [1.0, 0.0, 0.0], "yaw": 1.0, "run": 0.0,
              "m": "ground", "a": None, "h": 0, "tn": 0, "dv": 0, "cl": 0, "td": 99},
    })
    t0 = time.perf_counter()
    conn.request("POST", "/api/mp", body=body, headers={"content-type": "application/json"})
    conn.getresponse().read()
    return (time.perf_counter() - t0) * 1000.0

# warm both paths
tick(); get("/")

for _ in range(8): get("/")          # network floor, warm connection
floors = [get("/") for _ in range(30)]
for _ in range(5): tick()            # warm handler path
ticks = [tick() for _ in range(40)]

def s(a):
    a.sort()
    return f"min {a[0]:5.0f} | med {statistics.median(a):5.0f} | p95 {a[int(len(a)*.95)-1]:5.0f} | max {a[-1]:5.0f}"

print(f"GET / (network floor, keep-alive): {s(floors)}")
print(f"POST /api/mp (full tick):           {s(ticks)}")
med = statistics.median(floors)
print(f"handler+DB cost (median): {statistics.median(ticks) - med:.0f} ms  (p95: {ticks[int(len(ticks)*.95)-1] - floors[int(len(floors)*.95)-1]:.0f} ms)")
