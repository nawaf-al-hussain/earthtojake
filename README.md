# earthtojake — 2.5D study replica

> **Attribution & IP notice.** `2.5D` (https://25d.earthtojake.com/) is a browser game by
> **Jake Fitzgerald (@earthtojake)**. The game's code, models, textures, audio and level data
> are his copyrighted work. This repository is a **private study / reverse-engineering
> reference**. Do not publish, redistribute or monetize anything in this repo without the
> author's permission. If you build a derivative, replace the author's assets with your own
> before making it public.

## What lives here

| Folder | Contents |
| --- | --- |
| `report/` | `REVERSE-ENGINEERING.md` — everything we learned about how the game works |
| `reference/` | Ground truth captured from the live site: `index.html`, the Vite bundle (+ prettified copy), CSS, fonts, music, and the raw network captures of the scene handshake |
| `extracted/` | **Decrypted** scene container: the character model `scene.glb` (Carla), the texture atlas, and the 3 world paintings |
| `tools/` | Python scripts that reproduce the whole pipeline (handshake, decryption, extraction) |
| `prototype/` | Original-code Three.js r180 build: procedural city + swing physics, loads the extracted character model |

## Prototype (playable)

`cd prototype && npm install && npm run dev` — a seeded procedural city
(13×13 blocks, district height falloff, lit-window facades, water towers,
antennas, billboards, streets + river), a character controller
(WASD / Shift sprint / Space jump-dive / hold E to swing, drag to aim,
wheel zoom), rooftop collision, coins, HUD (`swing` timer metric included),
and Carla (extracted rig) playing her walk clip.

All prototype code is **original** — nothing was decompiled from the bundle;
the reference look and mechanics list come from `report/REVERSE-ENGINEERING.md`.
Validation shots are generated headlessly via `tools/validate_proto.py`
(`?freeze&shot=spawn|city|swing`).

## Headline findings

1. **Stack**: Three.js **r180** (WebGL 2), Vite build, no external model files — the whole
   city streams from one encrypted binary endpoint.
2. **Scene protocol**: `POST /scene/36a0d105594b6746-0` with a 65-byte ECDH P-256 public key
   as the body. Response = server public key (65 B) + IV (12 B) + AES-256-GCM ciphertext.
   AAD is the URL pathname. Fully replicated in `tools/scene_handshake.py`.
3. **Scene container** (3,204,029 B plaintext): u32 length header + JSON manifest (glTF 2.0
   descriptor + painting list) + 3 WebP paintings + one binary buffer holding the character
   texture atlas (JPEG) + meshopt-compressed geometry streams.
4. **Character**: rigged mesh named "Carla", 88 joints, `Walk` animation (59 channels),
   texture atlas 1.2 MB JPEG, delivered via `EXT_meshopt_compression` (glTF-Transform v4.5.1).
5. **Audio**: two music beds (`rooftops`, `crossings`), no SFX files — everything else is
   procedural (Web Audio + shaders).
6. **Gameplay** (from the bundle's UI strings): WASD move, Shift sprint, Space jump/dive,
   hold E to swing (rope pivot physics), drag to aim, coin collectibles, time trials,
   radio/POI flavor system across a hand-authored city.

## Quick start

```bash
# pipeline tools (Python 3.11+, pip install requests cryptography)
python3 tools/scene_handshake.py     # re-run the ECDH handshake + decrypt the scene
python3 tools/extract_final2.py      # re-extract paintings, atlas and scene.glb

# prototype
cd prototype && npm install && npm run dev
```

See `report/REVERSE-ENGINEERING.md` for the full write-up.
