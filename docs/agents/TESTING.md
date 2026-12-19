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
| 2026-12-19 | `79d560d` (`foundation/agent-onboarding`, session baseline) | `npm run test:activity` | Debian 13, Node v24.23.0 | **Pass — 1058/1058** (85.5 s) | Baseline re-verification before starting the swing-sphere extrapolation task; no drift from the `6b272b8` result. |
| 2026-12-19 | working tree, pre-implementation | golden tests run against the un-changed linear carry | same | **Fail — 2 of 4 new, exactly as the parity gap predicts** | Sphere invariant: `radius at dt 0.1 30.004166377355 is not within 1e-9 of 30` (linear carry leaves the rope); snap-back feed: `carried x 3 is not within 1e-9 of 2.9950024994048445` (straight line, not the arc). Degenerate-fallback and pause tests pass before the change — they pin behaviour that must not change. |
| 2026-12-19 | `5b85464` (swing-sphere extrapolation) | `node --test test/crowd-trace.test.mjs` | same | **Pass — 17/17** | Sphere invariant exact to 1e-6 at dt .1/.6/FLY; speed kept; rope plane kept; backwards on-sphere; carry held at FLY; snap-back continuity; degenerate fallbacks; paused swing held. One old linear-carry assertion corrected to the arc (the defect this change fixes). |
| 2026-12-19 | `5b85464` | `npm run test:activity` | same | **Pass — 1062/1062** (85.5 s) | Full gate with the extrapolation live: no ripples in the crowd/actor/budget suites; wire, room, worker, motor untouched. |
