#!/usr/bin/env python3
"""Stride calibration + rig constants for the Carla Walk clip — offline harness.

Reads the decrypted scene manifest (extracted/scene-manifest.json — the glTF
descriptor inside the scene container) and emits
prototype/src/player/anim/walkCalibration.js:

  * the Walk clip's authored natural ground speed (glTF extras.metersPerSecond),
    its duration and stride length — the numbers the locomotion phase clock
    needs so planted feet track the world instead of skating;
  * the key bone-name table (single source of truth for resolveBones);
  * the original pose engine's grip constants (reference only, Tier 2 inputs);
  * forward-kinematics sanity numbers (model height, shoulder/eye heights,
    arm reach) printed so the grip geometry is checkable without a browser.

Run:  python3 tools/stride_calibrate.py            # regenerate the JS module
      python3 tools/stride_calibrate.py --check    # verify only, no write
"""
import argparse, json, math, os, sys
import numpy as np

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MANIFEST = os.path.join(REPO, "extracted", "scene-manifest.json")
OUT = os.path.join(REPO, "prototype", "src", "player", "anim", "walkCalibration.js")


def quat(q):
    return np.array(q, dtype=float)


def qmul(a, b):
    ax, ay, az, aw = a
    bx, by, bz, bw = b
    return np.array([
        aw * bx + ax * bw + ay * bz - az * by,
        aw * by - ax * bz + ay * bw + az * bx,
        aw * bz + ax * by - ay * bx + az * bw,
        aw * bw - ax * bx - ay * by - az * bz,
    ])


def qrot(q, v):
    t = qmul(q, np.array([v[0], v[1], v[2], 0.0]))
    return qmul(t, np.array([-q[0], -q[1], -q[2], q[3]]))[:3]


def fk(nodes, chain):
    """world (root-frame) position + accumulated rotation along a node chain."""
    pos = np.zeros(3)
    rot = np.array([0.0, 0.0, 0.0, 1.0])
    world = {}
    for idx in chain:
        n = nodes[idx]
        tr = np.array(n.get("translation", [0, 0, 0]), dtype=float)
        pos = pos + qrot(rot, tr)
        r = n.get("rotation")
        if r:
            rot = qmul(rot, quat(r))
        world[idx] = (pos.copy(), rot.copy())
    return world


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true", help="verify only, do not write")
    args = ap.parse_args()

    manifest = json.load(open(MANIFEST))
    d = manifest["descriptor"]
    nodes = d["nodes"]
    walk = next(a for a in d["animations"] if a["name"] == "Walk")
    dur = max(d["accessors"][s["input"]]["max"][0] for s in walk["samplers"])
    mps = float(walk["extras"]["metersPerSecond"])
    print(f"Walk clip: duration={dur:.6f}s  authored naturalSpeed={mps} m/s  "
          f"stride/cycle={mps * dur:.3f} m  channels={len(walk['channels'])}")

    name2idx = {n.get("name"): i for i, n in enumerate(nodes) if "name" in n}
    idx = name2idx.__getitem__
    root, hip = idx("root"), idx("hip")
    spine = [idx("spine_01"), idx("spine_02"), idx("spine_03")]
    sh_l, ua_l, la_l, ha_l = idx("shoulder_l"), idx("upperarm_l"), idx("lowerarm_l"), idx("hand_l")
    sh_r, ua_r, la_r, ha_r = idx("shoulder_r"), idx("upperarm_r"), idx("lowerarm_r"), idx("hand_r")
    ul_l, ll_l, ft_l = idx("upperleg_l"), idx("lowerleg_l"), idx("foot_l")
    ul_r, ll_r, ft_r = idx("upperleg_r"), idx("lowerleg_r"), idx("foot_r")

    spine_w = fk(nodes, [root, hip] + spine + [idx("neck"), idx("head")])
    armL_w = fk(nodes, [root, hip] + spine + [sh_l, ua_l, la_l, ha_l])
    armR_w = fk(nodes, [root, hip] + spine + [sh_r, ua_r, la_r, ha_r])
    legL_w = fk(nodes, [root, hip, ul_l, ll_l, ft_l])
    legR_w = fk(nodes, [root, hip, ul_r, ll_r, ft_r])

    hip_p = spine_w[hip][0]
    shL_p = armL_w[sh_l][0]
    haL_p = armL_w[ha_l][0]
    ftL_p = legL_w[ft_l][0]
    crown = spine_w[idx("neck")][0][1] + np.linalg.norm(
        np.array(nodes[idx("head_end")]["translation"])) + 0.02
    sole = min(ftL_p[1], legR_w[ft_r][0][1]) - np.linalg.norm(
        np.array(nodes[idx("ball_l")]["translation"])) - 0.02
    h = crown - sole
    s = 1.75 / h
    print(f"raw rig: hip y={hip_p[1]:.4f} crown≈{crown:.4f} sole≈{sole:.4f} "
          f"height≈{h:.4f} -> runtime carlaRoot scale≈{s:.4f}")

    ua_len = np.linalg.norm(armL_w[la_l][0] - armL_w[ua_l][0])
    la_len = np.linalg.norm(armL_w[ha_l][0] - armL_w[la_l][0])
    reach = (ua_len + la_len + 0.10) * s
    eye_y = 1.75 * 0.85  # player.js rope end height (PLAYER_H * 0.85)
    sh_y = shL_p[1] * s
    print(f"arm segments: upper={ua_len:.4f} lower={la_len:.4f} reach≈{reach:.3f} m (scaled)")
    print(f"shoulder height≈{sh_y:.3f} m, rope end (eye) at {eye_y:.4f} m — "
          f"grip {'reachable' if reach >= abs(eye_y - sh_y) else 'NOT reachable'}")

    ul_len = np.linalg.norm(legL_w[ll_l][0] - legL_w[ul_l][0])
    ll_len = np.linalg.norm(legL_w[ft_l][0] - legL_w[ll_l][0])
    leg_span = math.sqrt(max(0.0, (ul_len + ll_len) ** 2 - (hip_p[1] - ftL_p[1]) ** 2)) * s
    print(f"leg segments: upper={ul_len:.4f} lower={ll_len:.4f} "
          f"max step span≈{leg_span:.3f} m vs authored step={mps * dur / 2:.3f} m "
          f"-> clip relies on its animated foot-translation channels "
          f"({'present' if any(c['target']['path'] == 'translation' and nodes[c['target']['node']].get('name','').startswith('foot') for c in walk['channels']) else 'MISSING'})")

    hip_trans = any(c["target"]["path"] == "translation" and c["target"]["node"] == hip
                    for c in walk["channels"])
    print(f"hip translation channel animated (root motion): {hip_trans}")

    js = f"""// GENERATED by tools/stride_calibrate.py from extracted/scene-manifest.json
// (scene build 36a0d105594b6746-0, glTF-Transform v4.5.1). Do not hand-edit the
// numbers — re-run the tool. The Walk clip carries its own authored ground
// speed in glTF extras; everything else is measured from the bind-pose
// skeleton by forward kinematics.
export const WALK_NATURAL_SPEED = {mps}; // m/s — Walk clip extras.metersPerSecond
export const WALK_CLIP_DURATION = {dur!r}; // s — Walk clip input accessor max
export const WALK_STRIDE_LENGTH = {mps * dur:.4f}; // m travelled per full cycle at 1x
export const CARLA_RAW_HEIGHT = {h:.4f}; // raw rig height, bind pose (analysis value; runtime uses the real bounding box)

// below this speed locomotion fades to idle (m/s)
export const IDLE_SPEED = 0.8;
// hard ceiling on the stride phase rate, just above sprint (m/s equivalent)
export const MAX_STRIDE_SPEED = 7.9;

// key bone names — single source of truth for CarlaAnim's bone resolution
export const BONE_NAMES = {{
  hip: "hip",
  spine: ["spine_01", "spine_02", "spine_03"],
  neck: "neck",
  head: "head",
  shoulder: ["shoulder_l", "shoulder_r"],
  upperarm: ["upperarm_l", "upperarm_r"],
  lowerarm: ["lowerarm_l", "lowerarm_r"],
  hand: ["hand_l", "hand_r"],
  upperleg: ["upperleg_l", "upperleg_r"],
  lowerleg: ["lowerleg_l", "lowerleg_r"],
  foot: ["foot_l", "foot_r"],
}};

// original pose-engine grip constants (reference/bundle-prettified.js @218561,
// the Gu0 swing pose) — recorded for Tier 2; Tier 1 aims the arm
// geometrically at the rope instead.
export const GRIP_UPPERARM = 1.58; // rad
export const GRIP_LOWERARM = 0.83; // rad
"""
    if args.check:
        current = open(OUT).read() if os.path.exists(OUT) else ""
        print("calibration module", "up to date" if current == js else "STALE — re-run without --check")
        return 0 if current == js else 1
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    open(OUT, "w").write(js)
    print(f"wrote {OUT}")


if __name__ == "__main__":
    sys.exit(main())
