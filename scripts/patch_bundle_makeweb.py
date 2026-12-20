#!/usr/bin/env python3
"""Expose the game's own web/rope renderer to the mod layer — additive only.

The multiplayer mod needs to draw the REMOTE player's web with the game's own
ink renderer (the "Silverpoint" pass: camera-facing ink ribbons, cast/catch/
release flicks, wrist/feet spark trails) instead of a lookalike hand-rolled
ribbon. The game builds that renderer inside gp0 via `ip0(t)` (t = engine):
each instance owns its ink buffer, its per-hand swing springs and its spark
pools, steps with (time, dt, motor-like{action,yaw,position}, actor-like
{wrists,feet,eyes}) and is exactly what draws the local player's web.

Three additive touches, no byte of existing behavior changed:
  1. Bh0's return gains `inkMesh:l` — a handle to the instance's Silverpoint
     mesh (the mod checks drawRange/visible to verify ink is streaming).
  2. ip0's return gains `ink:o` — the instance's ink buffer (carries inkMesh).
  3. gp0 publishes a factory after its locals:
        try{window.__2d5.makeWeb=()=>ip0(t)}catch(_){}
     Each call returns an independent renderer (own "Silverpoint" mesh, own
     spring state), so every ghost draws with the game's exact ink look while
     the local player's instance stays untouched. Idempotent.
"""
import sys

BUNDLE = "/home/z/my-project/work/repo-earthtojake/prototype/public/assets/index-mp2-actors.js"
PATCHES = [
    ("return{begin:p,point:x,end:m,flush:g,face:e}",
     "return{begin:p,point:x,end:m,flush:g,face:e,inkMesh:l}"),
    ("return{step:a,reset:s}",
     "return{step:a,reset:s,ink:o}"),
    ("let h=0,p=0,x=0,m=0;function g(b=!1){",
     "let h=0,p=0,x=0,m=0;try{window.__2d5.makeWeb=()=>ip0(t)}catch(_){}function g(b=!1){"),
]

def main():
    src = open(BUNDLE, "r", encoding="utf-8").read()
    if "window.__2d5.makeWeb" in src and "inkMesh:l" in src:
        print("bundle already patched — nothing to do")
        return 0
    for old, new in PATCHES:
        count = src.count(old)
        if count != 1:
            print(f"anchor not unique (found {count}) for: {old[:50]}… — aborting")
            return 1
        src = src.replace(old, new, 1)
    open(BUNDLE, "w", encoding="utf-8").write(src)
    added = sum(len(n) - len(o) for o, n in PATCHES)
    print(f"patched: makeWeb factory + inkMesh/ink handles (+{added} bytes, additive)")
    return 0

if __name__ == "__main__":
    sys.exit(main())
