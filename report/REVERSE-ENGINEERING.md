# 2.5D — Reverse-engineering report

Target: `https://25d.earthtojake.com/` (game title **2.5D**), captured 2026-12-13.
All findings below were verified against the live site and the served bundle.

## 1. Delivery & stack

| Layer | Finding |
| --- | --- |
| Hosting | Cloudflare (static assets cached, `/scene/*` dynamic, `no-store`) |
| Build | Vite (hashed single bundle `index-bWaQDrg1.js`, CSS `index-B04PzigQ.css`) |
| Engine | Three.js **r180** (`window.__THREE__ = "180"`), WebGL 2 required (explicit error string in bundle) |
| Loaders bundled | GLTFLoader, Draco, KTX2, meshopt — meshopt is the one actually used |
| Fonts | Barlow 500 (UI), Barlow Condensed 800 italic (display) — self-hosted woff2 |
| Audio | 2 music beds: `rooftops-DBAoloaB.mp3`, `crossings-D4z60vKR.mp3` (fetched via `new URL(..., import.meta.url)`) |
| Analytics | Cloudflare RUM beacon; skipped when `navigator.webdriver` is true (anti-automation check on telemetry only) |
| External files | None besides the above + the scene endpoint. The whole city arrives over one encrypted POST response. |

`index.html` is a 2.3 KB shell: a full-screen `<canvas id="scene">` with an aria-label
documenting the controls, plus an inline SVG loading screen ("dawn" skyline with a
progress bar that tracks the scene download).

## 2. Scene endpoint protocol (fully decoded)

**Request**

```
POST /scene/36a0d105594b6746-0
Content-Type: application/octet-stream
Body: 65 bytes — raw uncompressed EC point (0x04 || X || Y) — client's ECDH P-256 public key
```

The client generates a fresh P-256 keypair per session (`crypto.subtle.generateKey`,
private key non-extractable) and sends only the public key. The hex segment in the URL
(`36a0d105594b6746`) identifies the city build. The URL is stored as a manifest with
`offset: 0, length: 3204029` — the code supports sharded/ranged scenes (three parallel
fetchers), but the current build uses a single shard.

**Response** — 3,204,122 bytes:

| Range | Size | Content |
| --- | --- | --- |
| `[0:65]` | 65 B | Server's ECDH P-256 public key (starts `0x04`) |
| `[65:77]` | 12 B | AES-GCM IV |
| `[77:]` | 3,204,045 B | Ciphertext + 16-byte GCM tag |

**Key agreement**: client derives an AES-256-GCM key via WebCrypto `deriveKey` from
`(client private key, server public key)`. WebCrypto ECDH `deriveKey` applies no KDF —
the derived key material is the **raw 32-byte x-coordinate of the shared point**.

**Decryption**: AES-256-GCM, IV = `response[65:77]`, **AAD = the URL pathname**
(`/scene/36a0d105594b6746-0`).

Verified end-to-end in `tools/scene_handshake.py` with a freshly generated keypair —
GCM tag validates and the 3,204,029-byte plaintext parses (see §3). The encrypted
response is byte-stable across sessions (same size), i.e. the city payload is
deterministic per city id; only the key envelope is fresh per session.

## 3. Scene container format (plaintext)

```
[0:4]        u32 LE = 36,759        JSON section length
[4:36,763]   JSON manifest          {"paintings": [...], "descriptor": {...glTF 2.0...}}
[36,763:…]   binary section:
             painting 0 "sundown"   WebP, 431,436 B
             painting 1 "east"      WebP, 365,954 B
             painting 2 "flight"    WebP, 964,804 B
             buffer                 1,405,072 B (see below)
```

Total: 4 + 36,759 + 431,436 + 365,954 + 964,804 + 1,405,072 = **3,204,029** ✓

The JSON `descriptor` is a full **glTF 2.0 document** (asset generator: glTF-Transform
v4.5.1; extensions: `EXT_meshopt_compression`, `KHR_mesh_quantization`) with 96 accessors,
11 bufferViews, 89 nodes, 1 mesh (1 primitive), 1 skin, 1 animation.

Buffer layout (buffer 0 is the only physical buffer; buffer 1 is a meshopt *fallback*
descriptor whose bytes are not shipped):

| Offset in buffer 0 | Size | Content |
| --- | --- | --- |
| `0` | 1,222,745 | Character texture atlas — JPEG (bufferView 0; `image/jpeg`) |
| `1,222,752` | ~182,320 | 10 meshopt-compressed streams (ATTRIBUTES / TRIANGLES, filters QUATERNION, OCTAHEDRAL, EXPONENTIAL) |

All 10 compressed streams were validated with the real `MeshoptDecoder`
(9/10 in the first validation pass; the 10th was a test-harness argument mistake —
same decode path, verified separately). Extracted artifacts are in `extracted/`:

- `scene.glb` — self-contained GLB (1.44 MB) that loads in Three.js GLTFLoader with
  `MeshoptDecoder`
- `carla-texture-atlas.jpg` — the atlas
- `paintings/painting-{0,1,2}-*.webp` — the world paintings
- `scene-manifest.json` — the exact JSON manifest

## 4. Character rig

- Root node name: **Carla** (female protagonist seen on the loading screen artwork)
- Skin: 88 joints — `hip → spine_01..03 → neck → head`, facial bones (jaw, eyes, eyelids,
  brows), full arms/legs with fingers
- Animation: `Walk`, 59 channels
- Material: single PBR material, roughness 0.71, metallic 0, base color texture = the atlas

## 5. Gameplay systems (from bundle string/structure analysis)

- **Controls** (canvas aria-label + UI strings): WASD move, Shift sprint, Space
  jump/dive, hold E to swing, Escape opens the control sheet; "Hold and drag to swing",
  "Drag to aim".
- **Swing physics**: rope/pivot model — a `swing(position, pivot, normal)` function plus a
  `swing_ms` timing metric; swing rope renders as a line to the pivot.
- **Movement**: character-controller with `runSpeed`, per-surface `speed` scaling,
  vertical velocity `vy`, impact/splash states (water interaction exists).
- **Collectibles**: coin objects (`coin`, `COIN`).
- **Modes**: time trials (`Time trial`), scoring.
- **World dressing**: the city is heavily hand-authored — street plates (`ATLAS ST`,
  `SUNDIAL PL`), shop/POI labels ("Swing Café", "Community Music School", "Maritime
  Reading Library", "Pigeon loft", "NIGHT RADIO"…), rooftop sets ("Rooftop aerials ·
  coax, cleats & steel"), district taglines ("ROOFTOPS BLOOM", "The rooftop garden"),
  radio flavor text, event signage ("SUNDAY • DAWN", "MUSIC AT SIX").
- **Ambient life**: pigeons (perched + homing), cranes, barges/pier cranes, tire shadows,
  window dressing systems — all instanced.
- **Rendering**: custom lighting shader chunk (`sunlit(vec3 p, vec3 n, out float sky)`) —
  a single-sun analytic lighting model with sky term; shadow-mapped directional sun;
  sunset palette; fog. Evening-city look matches the screenshots in `reference/`.
- **Loading**: progress = 0.71 weight on scene download, rest on parse/decode stages.

## 6. Reproduction pipeline

Everything is scripted; re-runnable end-to-end:

1. `tools/scene_handshake.py` — generate keypair → POST → ECDH → AES-GCM decrypt → save
   plaintext + metadata. Confirms the protocol independently of the browser.
2. `tools/parse_scene_container.py` — parse the container header/JSON.
3. `tools/extract_final2.py` — slice paintings, carve the JPEG atlas, remap meshopt
   bufferViews, emit `scene.glb` + `scene-meta.json`.
4. `reference/captures/` — raw request/response pair captured from a live browser session
   (for byte-level comparison).

Browser-side hooks used during analysis: `crypto.subtle.decrypt` wrapper +
CDP `Network.getResponseBody` (see `tools/capture_decrypt.py`,
`tools/capture_scene.py`).

## 7. What a replica needs

| System | Status |
| --- | --- |
| Character + atlas + walk cycle | Extracted — loadable via `prototype/` |
| City geometry | NOT extractable from the client — it streams decrypted from the server per city id; a replica must either proxy the live endpoint (study only) or rebuild a procedural city |
| Renderer | Reimplement: Three.js r180, WebGL2, sun/shadow + `sunlit`-style analytic shading, sunset fog |
| Character controller | WASD/sprint/jump/dive + rope-swing pivot physics (`swing_ms` timing) |
| Audio | 2 music beds extracted; SFX are procedural (Web Audio synthesis) |
| UI | Inline SVG loading screen, Barlow/Barlow Condensed type, control sheet, HUD strings |
| Painting/text atlas | The 3 WebP paintings + all world text live in the shader/UI code, not external files |

## 8. Legal note

The scene endpoint yields Jake Fitzgerald's authored city data. Replaying the handshake
for interoperability study is documented here; however the decrypted payload, the bundle,
and the audio/fonts remain the author's property. This repo stays private. For any public
release: obtain permission or replace every asset with original work.
