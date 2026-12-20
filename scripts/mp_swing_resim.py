#!/usr/bin/env python3
"""Offline re-simulation of mp's ghost interpolation math, old vs new
extrapolation, against the ANALYTIC pendulum path from the swing sim.

Uses the snapshot buffer recorded earlier (/tmp/swing_diag.json) if present,
else synthesizes snapshots from the analytic path at 120ms with 0.1 quantize.
Measures per-frame render position error vs truth: median / p95 / max, and
'jerk' (frame-to-frame delta of velocity) which is what the eye reads as chop.
"""
import json, math, os

SIM = dict(anchor=(100.0, 452.0, 300.0), L=12.0, speed=1.05, amp=1.12,
           azim=math.pi / 7)
EX_TAU = 0.7
SNAP_DIST = 6.0
DAMP_K = 42.0

def truth(t):
    a, L, sp, amp, az = SIM["anchor"], SIM["L"], SIM["speed"], SIM["amp"], SIM["azim"]
    th = math.sin(t * sp) * amp
    dth = math.cos(t * sp) * sp * amp
    dx, dz = math.cos(az), math.sin(az)
    px = a[0] + dx * math.sin(th) * L
    py = a[1] - math.cos(th) * L
    pz = a[2] + dz * math.sin(th) * L
    vx = dx * math.cos(th) * dth * L
    vy = math.sin(th) * dth * L
    vz = dz * math.cos(th) * dth * L
    return (px, py, pz), (vx, vy, vz)

def snapshots(t_end, tick=0.12):
    buf = []
    t = 0.0
    n = 0
    while t <= t_end:
        (p, v) = truth(t)
        yaw = math.atan2(v[0], v[2])
        if yaw < 0: yaw += 2 * math.pi
        s = dict(
            t=t * 1000.0,
            arr=(t + 0.04 + 0.02 * abs(math.sin(n * 5.1))) * 1000.0,  # network arrival
            p=[round(p[0], 1), round(p[1], 1), round(p[2], 1)],
            v=[round(v[0], 1), round(v[1], 1), round(v[2], 1)],
            yaw=round(yaw, 3), run=8.0, m="swing",
            a=[SIM["anchor"][0], SIM["anchor"][1], SIM["anchor"][2]], tn=1.0)
        if buf and s["t"] <= buf[-1]["t"]:
            s["t"] = buf[-1]["t"] + 1
        buf.append(s)
        n += 1
        t += tick + (0.018 * math.sin(n * 2.7))  # mild network jitter
    return buf

def ang_lerp(a, b, t):
    d = ((b - a + math.pi) % (2 * math.pi) + 2 * math.pi) % (2 * math.pi) - math.pi
    return a + d * t

def simulate(buf, render_delay, mode, fps=60, t_end=14.0):
    """mode: 'linear' or 'pendulum' extrapolation."""
    dt = 1.0 / fps
    prev = None
    gp = None
    errs = []
    jerks = []
    prev_vel = None
    n_ex = 0
    t = 0.0
    while t <= t_end:
        now = t * 1000.0
        # only snapshots that have ARRIVED by now are usable (causality!)
        live = [s for s in buf if s["arr"] <= now]
        if len(live) < 2:
            t += dt
            continue
        rt = now - render_delay
        a = live[0]; b = live[-1]
        for i in range(len(live) - 1):
            if live[i]["t"] <= rt and live[i + 1]["t"] >= rt:
                a, b = live[i], live[i + 1]
                break
        jump = math.dist(b["p"], a["p"])
        if jump > SNAP_DIST:
            a = b
        span = max(1.0, b["t"] - a["t"])
        alpha = max(0.0, min(1.0, (rt - a["t"]) / span))
        ex = max(0.0, rt - b["t"])
        exT = min(ex, max(150.0, render_delay)) / 1000.0
        exs = exT - exT * exT / (2 * EX_TAU) if exT < EX_TAU else EX_TAU / 2
        spanS = span / 1000.0
        u2 = alpha * alpha; u3 = u2 * alpha
        h00 = 2 * u3 - 3 * u2 + 1; h10 = u3 - 2 * u2 + alpha
        h01 = 3 * u2 - 2 * u3; h11 = u3 - u2
        av, bv = a["v"], b["v"]
        hx = h00 * a["p"][0] + h10 * spanS * av[0] + h01 * b["p"][0] + h11 * spanS * bv[0]
        hy = h00 * a["p"][1] + h10 * spanS * av[1] + h01 * b["p"][1] + h11 * spanS * bv[1]
        hz = h00 * a["p"][2] + h10 * spanS * av[2] + h01 * b["p"][2] + h11 * spanS * bv[2]
        dev = (abs(hx - (a["p"][0] + (b["p"][0] - a["p"][0]) * alpha))
               + abs(hy - (a["p"][1] + (b["p"][1] - a["p"][1]) * alpha))
               + abs(hz - (a["p"][2] + (b["p"][2] - a["p"][2]) * alpha)))
        if dev > max(0.8, 0.3 * jump):
            hx = a["p"][0] + (b["p"][0] - a["p"][0]) * alpha
            hy = a["p"][1] + (b["p"][1] - a["p"][1]) * alpha
            hz = a["p"][2] + (b["p"][2] - a["p"][2]) * alpha
        px = hx + bv[0] * exs
        py = hy + bv[1] * exs
        pz = hz + bv[2] * exs
        if mode == "pendulum" and ex > 0:
            ax_, ay_, az_ = b["a"]
            rx, ry, rz = hx - ax_, hy - ay_, hz - az_
            rl = math.sqrt(rx * rx + ry * ry + rz * rz)
            vl = math.sqrt(bv[0] ** 2 + bv[1] ** 2 + bv[2] ** 2)
            if rl > 1.2 and vl > 0.01:
                rd = (bv[0] * rx + bv[1] * ry + bv[2] * rz) / (rl * rl)
                tx, ty, tz = bv[0] - rd * rx, bv[1] - rd * ry, bv[2] - rd * rz
                tln = math.sqrt(tx * tx + ty * ty + tz * tz)
                if tln > 0.01:
                    nx = (ry * tz - rz * ty) / (rl * tln)
                    ny = (rz * tx - rx * tz) / (rl * tln)
                    nz = (rx * ty - ry * tx) / (rl * tln)
                    ang = (tln / rl) * exs
                    ca, sa = math.cos(ang), math.sin(ang)
                    dn = nx * rx + ny * ry + nz * rz
                    px = ax_ + rx * ca + (ny * rz - nz * ry) * sa + nx * dn * (1 - ca)
                    py = ay_ + ry * ca + (nz * rx - nx * rz) * sa + ny * dn * (1 - ca)
                    pz = az_ + rz * ca + (nx * ry - ny * rx) * sa + nz * dn * (1 - ca)
        # render damper
        if gp is None:
            gp = [px, py, pz]
        else:
            kd = 1.0 - math.exp(-dt * DAMP_K)
            for i in range(3):
                gp[i] += ([px, py, pz][i] - gp[i]) * kd
        (tp, tv) = truth(t - render_delay / 1000.0 + 0.05)  # damper lag comp
        if t > 1.0:  # skip spin-up transient
            errs.append(math.dist(gp, tp))
            vel = [(gp[i] - prev[i]) / dt for i in range(3)] if prev else [0.0, 0.0, 0.0]
            if prev_vel is not None and prev is not None:
                jerks.append(math.dist(vel, prev_vel))
            prev_vel = vel
        prev = gp[:]
        if ex > 0: n_ex += 1
        t += dt
    errs.sort(); jerks.sort()
    n = len(errs)
    return dict(
        median_err=errs[n // 2], p95_err=errs[int(n * 0.95)], max_err=errs[-1],
        median_jerk=jerks[n // 2], p95_jerk=int2(jerks, 0.95), max_jerk=jerks[-1],
        extrap_share=n_ex / n)

def int2(arr, q):
    return arr[min(len(arr) - 1, int(len(arr) * q))]

def main():
    buf = snapshots(14.0)
    out = {}
    for rd in (160, 200, 260):
        for mode in ("linear", "pendulum"):
            r = simulate(buf, rd, mode)
            out[f"rd{rd}_{mode}"] = r
    print(f"{'variant':<18} {'medErr':>7} {'p95Err':>7} {'maxErr':>7} {'medJerk':>8} {'p95Jerk':>8} {'maxJerk':>8} {'extrap%':>8}")
    for k, r in out.items():
        print(f"{k:<18} {r['median_err']:>7.3f} {r['p95_err']:>7.3f} {r['max_err']:>7.3f} "
              f"{r['median_jerk']:>8.3f} {r['p95_jerk']:>8.3f} {r['max_jerk']:>8.3f} {r['extrap_share']:>8.1%}")

if __name__ == "__main__":
    main()
