#!/usr/bin/env python3
"""Parse the decrypted 25d scene container: JSON manifest + embedded binary assets."""
import struct, json, os, re

P = "/home/z/my-project/work/25d-analysis/decrypted"
plain = open(f"{P}/scene-plain.bin", "rb").read()
total = len(plain)
print("total:", total)

# header: first uint32 LE
hdr = struct.unpack("<I", plain[:4])[0]
print("hdr u32le:", hdr, hex(hdr))

# try JSON at offset 4 with that length
try:
    js = plain[4:4 + hdr].decode("utf-8")
    data = json.loads(js)
    print("JSON parsed, type:", type(data).__name__)
    print("top-level keys:", list(data.keys()) if isinstance(data, dict) else f"list[{len(data)}]")
    def summarize(obj, depth=0, name="root", maxdepth=3):
        pad = "  " * depth
        if isinstance(obj, dict):
            for k, v in obj.items():
                if isinstance(v, (dict, list)) and depth < maxdepth:
                    desc = f"{pad}- {k}: {type(v).__name__}[{len(v)}]"
                    extra = ""
                    if isinstance(v, list) and v and not isinstance(v[0], (dict, list)):
                        extra = f" e.g. {str(v[:3])[:100]}"
                    print(desc + extra)
                    if isinstance(v, dict):
                        summarize(v, depth+1, k, maxdepth)
                else:
                    print(f"{pad}- {k}: {str(v)[:120]}")
        elif isinstance(obj, list) and depth < maxdepth:
            print(f"{pad}{name}: list[{len(obj)}] first: {str(obj[0])[:160]}")
    summarize(data)
    with open(f"{P}/scene-manifest.json", "w") as f:
        f.write(js)
    print("manifest saved")
except Exception as e:
    print("json parse failed:", e)

# after JSON: what's there?
after = 4 + hdr
print(f"\nbytes after JSON: {total - after}")
print("tail region first 64 bytes:", plain[after:after+64].hex(" "))

# scan all RIFF regions and sizes
print("\n=== RIFF chunks ===")
i = 0
chunks = []
while True:
    i = plain.find(b"RIFF", i)
    if i < 0: break
    size = struct.unpack("<I", plain[i+4:i+8])[0]
    fourcc = plain[i+8:i+12]
    chunks.append((i, size, fourcc))
    i += 4
for off, size, cc in chunks:
    print(f"RIFF @ {off} size={size} fourcc={cc} -> end {off+8+size}")

# audio: ID3 or real mp3 frames
i = plain.find(b"ID3")
if i >= 0:
    # ID3v2 size = syncsafe
    b = plain[i+6:i+10]
    sz = (b[0]<<21)|(b[1]<<14)|(b[2]<<7)|b[3]
    print(f"\nID3 tag @ {i}, body {sz} bytes, frames head: {plain[i+10:i+30]}")
    print("context before:", plain[i-40:i].hex(" "))
EOF_MARKER = None
