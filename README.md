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
| `prototype/vercel.json` + `.vercelignore` | Deployment configuration — the only two files Vercel needs to build and serve the prototype |

## Rendering (original techniques, ported)

The prototype's look is rebuilt from techniques extracted out of the shipped
game bundle (`reference/bundle-prettified.js`), not hand-tuned guesswork:

- **Painted sky** — the original "Hour of the swifts" dome shader, verbatim,
  blending the two extracted backdrop paintings (`sundown` / `east`) along a
  sun-following crescent, plus the sun disc + horizon blush terms.
- **Aerial perspective** — the original analytical `air()` fog shader, verbatim,
  applied to every city surface (facades, roofs, streets) in `world/city.js`.
- **Facades** — procedural bay/window grid driven by the original building
  family table (`palette.js`), district wash palettes, amber/cold lit rooms,
  glass-tower ribbon glazing, masonry banding, setback tiers.
- **Post** — the original's `filmic()` shoulder, contrast pivot
  `(c-.42)*1.047+.429`, shadow press, grain and vignette (`systems/film.js`).

Headless screenshots: `?freeze&shot=city|spawn|swing` renders one deterministic
frame for `tools/validate_proto.py`.

## Deploy (Vercel)

The deploy is configured as code: **`prototype/vercel.json`** (inside the Vercel project's
Root Directory) installs and builds with `npm ci` / `vite build`, publishes `dist`, and
sets cache headers for the hashed bundle and the character model. `.vercelignore` (repo
root) keeps `reference/`, `extracted/`, `tools/` and `report/` out of the deployment
entirely — only the playable build ships.

> Note: the Vercel project uses **Root Directory = `prototype`** (that's why the project
> is named "prototype"), so deploy config must live in `prototype/vercel.json`. A
> repo-root `vercel.json` with `cd prototype …` commands will NOT work here — the build
> already runs with its working directory inside `prototype/`.

**Option A — Git integration (recommended)**

1. Make sure this repo is pushed to GitHub (it is private — keep it that way).
2. On vercel.com → **Add New… → Project** → Import `nawaf-al-hussain/earthtojake`.
3. Leave Framework Preset and all build settings untouched — `prototype/vercel.json`
   overrides them; just accept the defaults and hit **Deploy**.
4. Every push to `main` redeploys production automatically; every other branch gets a
   preview URL. This matches the "push everything every time" workflow.

**Option B — Vercel CLI**

```bash
npm i -g vercel
vercel           # from the repo root — links the project and deploys a preview
vercel --prod    # promote to production
```

**Keep the deployment private.** The built site serves the extracted character model
(`prototype/public/scene.glb`), so treat the deployment URL like the repo itself:
in Project → Settings → **Deployment Protection**, enable *Vercel Authentication*
(scope: All deployments) so the `*.vercel.app` URL requires a login, and share it only
with collaborators. For a genuinely public release, replace the extracted assets with
original ones first (see the IP notice at the top).

## Prototype (playable)

`cd prototype && npm install && npm run dev` — a seeded procedural city
(13×13 blocks, district height falloff, lit-window facades, water towers,
antennas, billboards, streets + river), a character controller
(WASD / Shift sprint / Space jump-dive / hold E to swing, drag to aim,
wheel zoom), rooftop collision, coins, HUD (`swing` timer metric included),
and Carla (extracted rig) playing her walk clip.

All prototype code is **original** — nothing was decompiled from the bundle;
the reference look and mechanics list come from `report/REVERSE-ENGINEERING.md`.
Carla is loaded **straight from the decrypted scene container** (`public/scene-container.bin`)
using the container's own loading technique (descriptor JSON + buffer-0 injection via a
loader plugin + meshopt decode) — the earlier re-exported GLBs broke the animation skin
data, which made the character render as a collapsed heap.
Validation shots are generated headlessly via `tools/validate_proto.py`
(`?freeze&shot=spawn|city|swing`).

## Headline findings

> Deployment note: the production build is fully static — one HTML page, hashed JS/CSS
> under `/assets/`, and `/scene.glb` — so it needs no server, no env vars, no functions.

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
