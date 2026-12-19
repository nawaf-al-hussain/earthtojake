#!/usr/bin/env python3
"""Build the final clean asset set from the 25d scene container + GLB with single compressed buffer."""
import struct, json, os, copy

P = "/home/z/my-project/work/25d-analysis/decrypted"
A = "/home/z/my-project/work/25d-analysis/assets/scene"
os.makedirs(f"{A}/gltf-clean", exist_ok=True)
plain = open(f"{P}/scene-plain.bin", "rb").read()

hdr = struct.unpack("<I", plain[:4])[0]
data = json.loads(plain[4:4+hdr].decode("utf-8"))
gl = data["descriptor"]
body = plain[4+hdr:]

sizes = [p[1] for p in data["paintings"]]
names = [p[0] for p in data["paintings"]]
pos = 0
for i, (n, s) in enumerate(zip(names, sizes)):
    open(f"{A}/painting-{i}-{n}.webp", "wb").write(body[pos:pos+s])
    pos += s

buf0 = body[pos:]
assert len(buf0) == gl["buffers"][0]["byteLength"]
open(f"{A}/carla-texture-atlas.jpg", "wb").write(buf0[:gl["bufferViews"][0]["byteLength"]])

# --- clean GLB: single buffer = buf0; compressed views remapped to their compressed locations; no fallback ---
g2 = copy.deepcopy(gl)
g2["buffers"] = [{"byteLength": len(buf0)}]
new_views = []
for bv in g2["bufferViews"]:
    ext = bv.get("extensions", {}).get("EXT_meshopt_compression")
    if ext:
        nv = {"buffer": 0, "byteOffset": ext["byteOffset"], "byteLength": ext["byteLength"]}
        if "byteStride" in ext: nv["byteStride"] = ext["byteStride"]
        nv["extensions"] = {"EXT_meshopt_compression": {
            "mode": ext["mode"], "count": ext["count"], "byteLength": bv["byteLength"]}
        }
        if "filter" in ext: nv["extensions"]["EXT_meshopt_compression"]["filter"] = ext["filter"]
        new_views.append(nv)
    else:
        bv.pop("extensions", None)
        new_views.append(bv)
g2["bufferViews"] = new_views

json_bytes = json.dumps(g2).encode()
json_bytes += b" " * ((4 - len(json_bytes) % 4) % 4)
bin_part = buf0
bin_part += b"\x00" * ((4 - len(bin_part) % 4) % 4)
total = 12 + 8 + len(json_bytes) + 8 + len(bin_part)
glb = struct.pack("<4sII", b"glTF", 2, total) + struct.pack("<I4s", len(json_bytes), b"JSON") + json_bytes + struct.pack("<I4s", len(bin_part), b"BIN\x00") + bin_part
open(f"{A}/gltf-clean/scene.glb", "wb").write(glb)
print(f"scene.glb: {total} bytes | bufferViews: {len(new_views)} (image + {len(new_views)-1} meshopt-compressed)")

# manifest for the repo
meta = {
    "container": {
        "size_plain": len(plain),
        "layout": [
            {"field": "u32le", "bytes": "0-4", "value": hdr},
            {"field": "json_manifest", "bytes": f"4-{4+hdr}"},
            {"field": "painting-sundown.webp", "bytes": f"{4+hdr}-{4+hdr+sizes[0]}"}, # r=1
            {"field": "painting-east.webp", "bytes": f"{4+hdr+sizes[0]}-{4+hdr+sizes[0]+sizes[1]}"},
            {"field": "painting-flight.webp", "bytes": f"{4+hdr+sizes[0]+sizes[1]}-{4+hdr+pos-4-hdr-4}"},
            {"field": "buffer0 (jpeg atlas + meshopt streams)", "bytes": f"{4+hdr+pos-4-hdr+ -4 +4}-{len(plain)}"},
        ],
        "checksum_plain_sha256": __import__("hashlib").sha256(plain).hexdigest(),
    },
    "character": {"name": gl["nodes"][0]["name"], "skin_joints": len(gl["skins"][0]["joints"]),
                   "animations": [a["name"] for a in gl["animations"]],
                   "animation_channels": len(gl["animations"][0]["channels"])},
    "textures": {"atlas": "carla-texture-atlas.jpg", "paintings": names},
}
json.dump(meta, open(f"{A}/scene-meta.json", "w"), indent=2)
print(json.dumps(meta["character"], indent=1))
