# Testing — strategy, commands, recorded results

Historical commit messages are **not** test results. Every claim of a
passing test must come with: command, environment, date, pass/fail, and
limitations. Append to the results table at the bottom; never edit old
rows (add a correcting row instead).

## What to run, by change type

| Change | Required commands |
| --- | --- |
| Anything at all | `npm run test:activity` (the gate) |
| Wire/protocol (`src/crowd/wire.js`) | `test:activity` + `node scripts/mp_wire_test.mjs` + a room-level suite review (`test/crowd-*.test.mjs`) |
| Room logic / backend (`src/crowd/room.js`, `worker/crowd.js`, `worker/live.js`) | `test:activity` (crowd-rooms, crowd-wire, live, leaving suites) + local multiplayer smoke via `tools/crowd/server.mjs` |
| Client join/render (`src/crowd/index.js`, actors/figure/strands) | `test:activity` + browser run of `npm test` where assets allow; check remote players visible, swinging animates, ropes visible, join/leave, budget steps |
| Movement (`src/game/motion/`, `motor.js`) | `test:activity` + `npm run test:footing` |
| Race/courses | `test:race`, `test:course` |
| Rendering lifecycle | `test:context`, plus `npm test` browser suite |
| Worker offload / districts | `test:offload` |
| Upstream adoption | the change's own covering tests + full `test:activity` |

Networking changes additionally deserve (adapted from the legacy test
program, port a probe from `main`'s `scripts/` when needed): packet
compatibility (both directions), snapshot cadence under latency,
interpolation/extrapolation behavior on lossy streams, disconnect and
reconnect, joins/leaves mid-swing, room capacity, malformed input
(`room.js` clamps; `wire.js` rejects), and fallback behavior (crowd off →
solo).

Rendering changes additionally deserve: normal gameplay, remote-player
visibility, swinging animations, rope/web visibility, different display
refresh rates where practical, and resource cleanup/disposal.

## Environment notes (verified 2026-12-18)

- Node v24.23.0 / npm 11.21.3 / git 2.47.3 / Debian 13 sandbox.
- FFmpeg 7.1.5 present. Playwright `chromium-1200` present in
  `~/.cache/ms-playwright`.
- Blender 5.2, ImageMagick, and the licensed Renderpeople archives are NOT
  available → `npm run pack` → `vite build` → browser suites are
  **environment-blocked** there. Run release-gating tests on an
  asset-equipped machine.

## Recorded results

| Date | Commit / branch | Command | Environment | Result | Notes |
| --- | --- | --- | --- | --- | --- |
| 2026-12-18 | `deea976` (`foundation/agent-onboarding`) | `npm run test:activity` | Debian 13, Node v24.23.0 | **Pass — 1031/1031** (74.7 s) | Confirms the historical "1,031 passing tests" claim on this exact commit. |
| 2026-12-18 | `deea976` | `node scripts/mp_wire_test.mjs` | same | Pass | Chat up/down round-trip; >64-char and control-char lines rejected. |
| 2026-12-18 | `deea976` | `npm run pack` | same | **Fail (environment)** | `Missing out/scans/Carla.glb` — licensed assets absent; not a code regression. |
| 2026-12-18 | `deea976` | `npm run build`, `npm test` | same | **Blocked** | Downstream of `pack`. Must run on an asset-equipped machine before any release decision. |
| 2026-12-18 | `f1730e1` (`foundation/agent-onboarding`) | `npm run test:activity` | Debian 13, Node v24.23.0 | **Pass — 1031/1031** (75.3 s) | Baseline re-verified on the session's starting HEAD before any change. |
| 2026-12-18 | `46c8521` + `105fe33` (upstream sync #1) | `npm run test:activity` | same | **Pass — 1050/1050** | Upstream's own tests came with the patches (island-cell, island-landmarks-last, fleet-kerbside, island-kerb-bodies; extended free/fleet/island-traffic). |
| 2026-12-18 | `105fe33` | `node --check` over all 1328 tracked `*.js`/`*.mjs` sources | same | Pass — 0 failures | Parse-only syntax/module-surface check; no execution. |
| 2026-12-18 | `105fe33` | `node scripts/mp_wire_test.mjs` | same | Pass | Chat up/down round-trip, long/control-char rejection still clean after sync #1. |
| 2026-12-18 | `105fe33` | `npx wrangler@4.173.1 deploy --dry-run` with a worker-only temp config (assets block stripped; repo untouched) | same | **Pass** | Worker bundles: 121.81 KiB / 35.67 KiB gzip; CROWD_ROOM, PLAY, CROWD bindings resolve. Real Worker-build validation without `out/edge`. |
| 2026-12-18 | `105fe33` | `npm run pack` → `vite build` (all modes) → `npm test` | same | **Fail (environment)** | `out/pack.bin` gate — needs `out/scans/Carla.glb` (licensed). Now precisely documented: `docs/build/PRODUCTION-BUILD.md`. |
| 2026-12-18 | `4c67a71` (friend locator) | `npm run test:activity` | same | **Pass — 1058/1058** | Includes the 8 new `test/crowd-locator.test.mjs` behaviours. Browser DOM path unverified here (asset-blocked) — mirrors the proven chip code. |
| 2026-12-18 | `22710d1` (`foundation/agent-onboarding`, first pushed state) | `npm run test:activity` (run via `npm test`) | same | **Pass — 1058/1058** (85.4 s) | Re-verified on the pushed HEAD after the session's sync; no drift from the `4c67a71` result. |
| 2026-12-18 | `22710d1` | `npm test` — build + browser portion (`vite build --mode test` → `node test/browser.mjs --local`) | same | **Fail (environment)** | `out/pack.bin` gate throws at config load ("Run npm run pack to prepare the scene") — the documented asset block, not a regression. Browser E2E still requires an asset-equipped machine. |
| 2026-12-18 | `22710d1` | `node scripts/mp_wire_test.mjs` | same | Pass | Chat round-trip and long-line/control-char rejection clean; the locator and sync #1 touched no wire code. |
| 2026-12-18 | `22710d1` | `npx wrangler@4.173.1 deploy --dry-run` with a worker-only temp config (assets block stripped, entry point made absolute; repo untouched) | same | **Pass** | Worker bundles: 122.38 KiB / 35.71 KiB gzip; CROWD_ROOM, PLAY, CROWD bindings resolve. `git diff 105fe33..22710d1 -- worker/` is empty, so the ~0.5 KiB delta vs the `105fe33` row is bundler/environment variance, not source change. |
| 2026-12-18 | `416c782` (`foundation/agent-onboarding`, Phase 3.1) | `npm ci` | Debian 13, Node v24.23.0 | Pass | 0 vulnerabilities; esbuild postinstall blocked by the allowScripts policy — harmless, vite config loads fine afterwards. |
| 2026-12-18 | `416c782` | `npm run test:activity` | same (post-`npm ci`) | **Pass — 1058/1058** (85.8 s) | Phase 3.1 baseline re-verification on the pushed HEAD. |
| 2026-12-18 | `416c782` | `npm run sound` | same | **Pass — first green step of the asset chain here** | FFmpeg 7.1.5 + libmp3lame present: `out/sound/crossings.mp3` + `rooftops-0..15.mp3` (17 files). The audio half of the vite gate now passes in this environment. |
| 2026-12-18 | `416c782` | `npm run pack` | same | **Fail (environment)** | Verbatim: `Error: Missing out/scans/Carla.glb. See "Get the character model" in README.md.` — licensed Renderpeople archives + Blender 5.2 + ImageMagick all absent (Blender/convert not on PATH; archives unobtainable without the license). Not a source failure. |
| 2026-12-18 | `416c782` | `npm test` | same | Activity **Pass — 1058/1058** (85.0 s); build + browser portion **Fail (environment)** | `vite build --mode test` throws at config load ("Run npm run pack to prepare the scene") — vite itself loads (esbuild fine), only the pack gate closes. Browser E2E incl. the locator's 13-point list stays blocked; see `docs/plans/FRIEND-LOCATOR.md` §Validation status. |
| 2026-12-18 | `416c782` | `node scripts/mp_wire_test.mjs` | same | Pass | Chat round-trip, long-line and control-char rejection clean. |
| 2026-12-18 | `416c782` | Live room smoke: `node tools/crowd/server.mjs --build smoke --host 127.0.0.1 --bots 3` (stub `out/smoke/index.html` in a scratch dir; no source touched) + `GET /crowd` | same | **Pass** | Real worker module + `room.js` + 3 bots; lobby route answers (`on`); startup line lists 3 bots; no errors. The page itself was not rendered — no browser claim made. |
| 2026-12-18 | environment | Sandbox restore flipped mode bits on 2500 tracked files (git diff: 0 insertions, 0 deletions) | same | Repaired before any work | Modes restored from the git index (`scripts/fix-filemodes.sh`, outside the repo); both worktrees clean; nothing committed — content never drifted. |
| 2026-12-18 | `6b272b8` (`foundation/agent-onboarding`, Phase 3.1 docs) | `npm run test:activity` | Debian 13, Node v24.23.0 | **Pass — 1058/1058** (85.2 s) | Re-verified on the Phase 3.1 docs head; docs-only delta from `416c782`, no drift. |
| 2026-12-18 | `6b272b8` | `node scripts/mp_wire_test.mjs` | same | Pass | Chat round-trip, long-line and control-char rejection clean. |
| 2026-12-18 | `6b272b8` | `npm run dev` | same | **Fail (environment — the same gate)** | Verbatim: `Error: Run npm run pack to prepare the scene.` at vite config load. `package.json` defines `dev = npm run build && npm run preview --` (a full gated build first) and the config throws on any non-build command, so even the dev/preview serve path sits behind the `out/pack.bin` gate — the repo has no un-gated browser path by design. Closes the last hypothetical serve avenue in asset-less environments. |
| 2026-12-18 | environment | Sandbox restore flipped mode bits again (2501 files; git diff: 0 insertions, 0 deletions) | same | Repaired before any work | This time handled with `git config core.filemode false` (local-only config, survives restores; content verified unchanged, nothing committed). |
| 2026-12-18 | `9bc8f76` (`feature/character-animation-system`) | glTF study of the supplied Spider-Man archive (analysis scripts kept in the sandbox, not the repo) | same | Pass — findings in `docs/plans/SPIDER-ANIMATION.md` | 54-joint Biped, 403 in-place clips, bin resolves exactly; rigs incompatible for retarget; the supplied character integrated on its own rig behind a clip state machine. |
| 2026-12-18 | `feb2256` (same branch) | `npm run test:activity` (`node --test test/*.test.mjs`) | same | **Pass — 1078/1078** | Baseline 1058 re-verified at session start (the `free.test.mjs` memory-timing test failed once inside the full run here and passed 13/13 standalone — environment, not code); +20 spider tests (controller 15, animator 5). |
| 2026-12-18 | `feb2256` | `node --check` over all tracked `*.js`/`*.mjs` sources | same | Pass — 0 failures | Includes the new `src/player/spider/*`, `scripts/spider*.mjs`, `tools/spider/*`. |
| 2026-12-18 | `feb2256` | `node scripts/mp_wire_test.mjs` | same | Pass | Chat round-trip clean; the spider work touches no wire code. |
| 2026-12-18 | `feb2256` | `node scripts/spider.mjs` (needs the archive files in `out/scans/spiderman/`, supplied by the owner) | same | **Pass** | `out/people/spider.bin`: 12.4 MiB, 54 joints, 23 clips of 165 channels, helpers dropped, root drift frozen on `swing_quit`/`swing_start_basic`/`wall_move_to_ground`; body and eye-lens primitives joined into one mesh. |
| 2026-12-18 | `13d0cc2` | `scripts/spider_shot.mjs` — headless Chromium (swiftshader WebGL) against `tools/spider/preview.mjs`, driving the real animator + controller | same | **Pass** | 23 clips load; texture binds (NoColorSpace); model faces +Z (no yaw correction); all 18 state buttons map to their intended clips; root drift ≤ 0.23 m everywhere except the takeoffs' baked 0.50 m lunge (accepted, motor-dominated); one-shot hold verified by unit tests. Screenshots in `out/shots/spider-*.png`. |
| 2026-12-18 | `feb2256` | `npm run build` | same | **Fail (environment)** | The documented `out/pack.bin` gate — the Spider-Man pack builds and previews standalone; the full client build still needs the Carla archives. |
| 2026-12-18 | `5699899` (feature branch, foundation synced) | `node --test test/spider-*.test.mjs test/crowd-*.test.mjs` | same | Pass — 28/28 | Post-merge verification before any stabilization work. |
| 2026-12-18 | `90e4ad5` (stabilization session) | `npm run test:activity` (`node --test test/*.test.mjs`) | same | **Pass — 1083/1083** | Baseline 1078 + 5 new `test/spider-figures.test.mjs` (stance layout parity, wall uprighting, retarget aliases, figures build, the size-0 phone-pool regression). The `free.test.mjs` memory-timing test passed inside this run. |
| 2026-12-18 | `90e4ad5` | `node --check` over all tracked `*.js`/`*.mjs` | same | Pass — 0 failures | 1505 files. |
| 2026-12-18 | `90e4ad5` | `node scripts/mp_wire_test.mjs` | same | Pass | No wire code touched. |
| 2026-12-18 | `90e4ad5` | `node scripts/spider.mjs` | same | **Pass** | Pack rebuilt (12.4 MiB, 23 clips); stances.js emitted (59 frames, wall uprighted); the root-drift freezes re-verified. |
| 2026-12-18 | `90e4ad5` | `scripts/spider_shot.mjs` headless-Chromium state sweep against `tools/spider/preview.mjs` | same | **Pass** | All 18 state buttons map to their intended state and clip after the changes; drift unchanged (≤0.23 m, takeoff lunge 0.51 m accepted). |
| 2026-12-18 | `90e4ad5` | figures mode (`?figures=1`) in the same headless Chromium | same | **Pass, with a known limit** | Three spider light figures render, placed and textured, through the real `figures()` pipeline incl. the phone path; their pose-scale vs the Biped's centimetre bone-locals is the documented gap wanting the in-game pass. Screenshots `out/shots/spider-figures*.png`. |
| 2026-12-18 | `90e4ad5` | `npm run build` | same | **Fail (environment)** | The documented `out/pack.bin` gate (needs `out/scans/Carla.glb`); unchanged since `6b272b8`'s `npm run dev` gate check. |
