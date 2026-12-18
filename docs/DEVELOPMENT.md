# DEVELOPMENT — commands, environment, verified baseline

Everything here was verified on 2026-12-18 against
`foundation/agent-onboarding` @ `deea976` unless marked otherwise. When the
scripts change, re-verify and update this page and `docs/STATUS.md`.

## Requirements

| Requirement | Notes |
| --- | --- |
| Node **>= 24** | `package.json` `engines`. Verified with v24.23.0, npm 11.21.3. |
| npm | `npm ci` installs cleanly. |
| FFmpeg with `libmp3lame` | Used by `npm run pack` / `npm run sound`. |
| Chromium (for browser tests) | Playwright's (`npx playwright install chromium`) or set `CHROME` to a Chromium executable. Software WebGL works but is slow. |
| Blender 5.2 + ImageMagick + licensed model archives | **Only** for building the character from scratch. The Renderpeople FBX archives (`rp_carla_rigged_001_FBX.zip`, `rp_nathan_animated_003_walking_FBX.zip`) and MakeHuman/MPFB + ICT FaceKit sources are **not** in the repository and must be obtained separately (see README, "Build it yourself"). `scripts/rig.py` writes `out/scans/Carla.glb`, which `npm run pack` requires. |

## Scripts (from `package.json`, verified)

| Command | What it does |
| --- | --- |
| `npm run pack` | Packs paintings, mesh, colour map and walk into `out/pack.bin` (+ `out/people/`). **Requires `out/scans/Carla.glb`.** |
| `npm run build` | `vite build`. Refuses to run without the packed scene ("Run npm run pack to prepare the scene"). |
| `npm run dev` | `build` + `preview` (serve through the local Worker). |
| `npm run preview` | `scripts/serve.mjs` serves the existing build; `-- --board` keeps an in-memory leaderboard board. |
| `npm run sound` | Records the city's sound (about a minute; needs FFmpeg). |
| `npm test` | `test:activity` + build `out/test` + headless-Chromium browser tests via `test/browser.mjs --local`. |
| `npm run test:activity` | `node --test test/*.test.mjs` — the Node suite (~140 files). |
| `npm run test:context` | Build `out/test`, lose the graphics context at make-time and during load. |
| `npm run test:footing` | Movement/climbing against real city geometry (build mode `capture`). |
| `npm run test:race` | Full race flow in a browser. |
| `npm run test:course` | Two scripted race pilots must finish in time range. |
| `npm run test:offload` | Same scene built three ways (workers on/off/no OffscreenCanvas) must agree. |
| `npm run capture` | Build `out/capture` (deterministic `?proof` clock). |
| `npm run island:fetch` / `island:data` | Fetch and build `data/island/` via `tools/island/`. |
| `npm run edge` | `pack` + `vite build --mode edge` (Worker bundle). |
| `npm run deploy` | `edge` + `npx wrangler@4.173.1 deploy`. |
| `node scripts/mp_wire_test.mjs` | Multiplayer chat/protocol round-trip in pure Node (no build needed). |
| `node scripts/spider.mjs` | Builds `out/people/spider.bin` (the Spider-Man character pack) from the archive files placed in `out/scans/spiderman/` (owner-supplied, never committed). Validates the rig, keeps the 23 clips the state machine plays, drops non-skinned helper channels, freezes baked root drift, embeds the diffuse map. |
| `node tools/spider/preview.mjs` | Dev-only preview of the Spider-Man animation system at `http://localhost:8123/` — state buttons feeding the real controller, a full transition chain, a clip picker and a root-drift probe; `scripts/spider_shot.mjs` verifies it in headless Chromium. |

## Verified baseline — 2026-12-18, deea976

| Check | Result |
| --- | --- |
| `npm ci` | OK (Node v24.23.0, Linux sandbox, Debian 13) |
| `npm run test:activity` | **1031 tests, 1031 pass, 0 fail** (74.7 s). Includes the crowd/wire/room/budget suites. Confirms the historical "1,031 passing tests" claim on this exact commit. |
| `node scripts/mp_wire_test.mjs` | OK — chat encode/decode round-trip, malformed input rejected. |
| `npm run pack` | **BLOCKED in this environment**: `Missing out/scans/Carla.glb` — the licensed character archives are not available here. Not a code regression. |
| `npm run build` / `npm test` (browser) | **Blocked downstream of `pack`** in this environment. Must be run where the character assets exist before any release decision. |

Rule for agents: record results exactly like the table above (command,
environment, pass/fail, limitation). Never claim a run you did not perform.

## Multiplayer local development

`tools/crowd/server.mjs` runs the same room code (`src/crowd/room.js`) as
the Durable Object for local multiplayer without Cloudflare;
`tools/crowd/bots.mjs` adds room members for testing. The page asks `/crowd`
before opening any socket, so a server without the route plays solo.

## Deployment configuration (`wrangler.jsonc`)

- Assets from `./out/edge`; the Worker runs first for `/`, `/index*`,
  `/scene/*`, `/play*`, `/vitals`, `/race/*`, `/courses/*`, `/crowd*`.
- `CROWD_ROOM` Durable Object + migration `crowd-1`; `vars.CROWD` = `on`/`off`
  kill switch (no redeploy needed to stop the crowd).
- `PLAY` D1 is bound (database id committed — an identifier, not a secret;
  see `docs/upstream/…` and the Phase 4 checklist in
  `migration/MIGRATION-PLAN.md`). Optional `ARCHIVE` R2, `STATS` D1, `TALLY`
  DO, cron, ratelimits are documented inline in the config.
- `PLAY_ORIGIN=https://your.domain npm run deploy` for a custom origin;
  `HOME` redirects extra hostnames.
