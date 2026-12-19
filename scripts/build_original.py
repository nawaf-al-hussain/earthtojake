#!/usr/bin/env python3
"""Stage the verbatim original bundle for hosting, plus the mod-layer hooks.

The bundle (reference/assets/index-bWaQDrg1.js) is served byte-for-byte except
for three documented patches:

1. Hnt() -> null: skip the ECDH handshake; the loader plain-GETs the decrypted
   container hosted at /scene/36a0d105594b6746-0.
2. jst return hook: expose the engine object and the game's own class set
   (Vector3, Color, Batch, RNG, ...) to window.__2d5 so external mods can add
   content through the game's own material factory.
3. gp0 hook: expose the game object (motor, actor, step/render) after boot.

Everything else is untouched.
"""
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
SRC = REPO / "reference" / "assets" / "index-bWaQDrg1.js"
DST = REPO / "prototype" / "public" / "assets" / "index-bWaQDrg1.js"

HANDSHAKE_OLD = ('async function Hnt(){const t=await crypto.subtle.generateKey(nH1,!1,'
                 '["deriveKey"]);return{bytes:await crypto.subtle.exportKey("raw",t.publicKey),'
                 'privateKey:t.privateKey}}')
HANDSHAKE_NEW = "async function Hnt(){return null}"

# end of jst: `(...,m.expose(L)}),h)` — insert the mod hook before returning h.
ENGINE_OLD = "m.expose(L)},h}function aH1(t){"
ENGINE_NEW = (
    "m.expose(L)},"
    "window.__2d5=window.__2d5||{},"
    "window.__2d5.engine=h,"
    "window.__2d5.three={V3:G,V2:F0,V4:pe,Col:je,M4:Z1,M3:In,Box3:c3,Frustum:P4,"
    "Mesh:ie,Geo:un,Attr:z0,Tex:ac,Plane:dm,Ortho:se1,RT:Ig,Depth:E61,"
    "Batch:tt,WallBatch:b71,RNG:Z,FrontSide:Qn,DoubleSide:J2,Nearest:v9,SRGB:Cb},"
    "h}function aH1(t){"
)

# after gp0: expose the game object (motor, actor, step/render, state) and
# snapshot the city collision shapes BEFORE the game clears the array.
GAME_OLD = "const u=gp0(r,d);r.shapes.length=0,"
GAME_NEW = (
    "const u=gp0(r,d);"
    "window.__2d5=window.__2d5||{},window.__2d5.game=u,"
    "window.__2d5.cityShapes=r.shapes.slice(),"
    "r.shapes.length=0,"
)

PATCHES = [
    ("handshake -> null", HANDSHAKE_OLD, HANDSHAKE_NEW),
    ("engine/class hooks at jst return", ENGINE_OLD, ENGINE_NEW),
    ("game hook after gp0 (with city shape snapshot)", GAME_OLD, GAME_NEW),
]

js = SRC.read_bytes().decode("utf-8")
for name, old, new in PATCHES:
    count = js.count(old)
    assert count == 1, f"patch '{name}': expected exactly one site, found {count}"
    js = js.replace(old, new)

DST.parent.mkdir(parents=True, exist_ok=True)
DST.write_text(js, encoding="utf-8")
print(f"wrote {DST} ({len(js)/1e6:.2f} MB): 3 patches applied (handshake, engine hook, game hook)")
