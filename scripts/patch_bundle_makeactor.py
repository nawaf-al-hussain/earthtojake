#!/usr/bin/env python3
"""Expose the game's actor factory to the mod layer — one additive line.

The multiplayer mod needs a SECOND instance of the game's own character
actor (fresh skeleton + the real animation closures) per remote player, so
ghosts are animated by the game's own pose math instead of a lookalike.

gp0 already calls `wh0(asset, engine.u)` to build the local player's actor.
We append a single additive statement right after it that stores a bound
factory on window.__2d5.makeActor:

    try{window.__2d5.makeActor=(S2)=>wh0(S2||o,n)}catch(_){}

`o` is the loaded asset, `n` is engine.u (the shared shader uniforms — every
actor stays lit by the same dusk scene). The factory takes an optional asset
override: the mod passes a shim asset ({scene: freshGroup+bind-pose
template}) because wh0 re-parents asset.scene under the new actor's root —
reusing the real asset would steal the local player's body.

No existing byte changes: the game's behavior is untouched, we only publish
a handle (same spirit as window.__2d5.engine/game/three). Idempotent.
"""
import sys

BUNDLE = "/home/z/my-project/work/repo-earthtojake/prototype/public/assets/index-mp2-actors.js"
ANCHOR = "function gp0(t,o){const{scene:e,u:n,camera:s}=t,a=wh0(o,n);e.add(a.root);const i=Qh0(t);t.actor=a,t.action=i.action;"
HOOK = "try{window.__2d5.makeActor=(S2)=>wh0(S2||o,n)}catch(_){}"

def main():
    src = open(BUNDLE, "r", encoding="utf-8").read()
    if "window.__2d5.makeActor" in src:
        print("bundle already patched — nothing to do")
        return 0
    count = src.count(ANCHOR)
    if count != 1:
        print(f"anchor not unique (found {count}) — aborting, bundle may have changed")
        return 1
    patched = src.replace(ANCHOR, ANCHOR + HOOK, 1)
    open(BUNDLE, "w", encoding="utf-8").write(patched)
    print(f"patched: exposed window.__2d5.makeActor (+{len(HOOK)} bytes, additive)")
    return 0

if __name__ == "__main__":
    sys.exit(main())
