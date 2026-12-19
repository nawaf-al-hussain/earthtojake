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
| 2026-12-19 | `task/spidey-mode` working tree (2379909 + the applied-hook changes) | `npm run test:activity` | Debian 13, Node v24.23.0 | **Pass — 1084/1084** | Covers the five spidey commits and the owner-approved hook application (1058 baseline + 18 mode-skeleton + 8 new applied-hook tests; `test/menu.test.mjs`'s settings rows updated in place for the Spider switch — no count change). New files: `src/game/motion/spidey/attach.js`, `src/game/motion/spidey/mode.js` extensions (`spideyInputSplit`, `spideyToggleSearch`, the moveBlend application). Shared-surface delta: `src/main.js`, `src/game/controls.js`, `src/game/input/menu.js`, `src/game/input/ink.js`, `src/game/input/controls.css`. No contract file touched. |
| 2026-12-19 | same tree | `node --check` over `src/main.js`, `src/game/motion/spidey/mode.js`, `src/game/motion/spidey/attach.js`, `src/game/input/menu.js`, `src/game/input/ink.js`, `src/game/controls.js` | same | Pass — 0 failures | Parse-only check of every file the hook touches; no execution. |
| 2026-12-19 | same tree | numeric probe of the applied hook (`node` driver over `createWebHook` + `createSpideyMode`, 1/60 steps) | same | Pass (probe, not a gate) | Swing from (0,40,0) along the view: passes under the anchor at t≈1.0 s (y≈42), rises to the far side, releases by tension at t=1.65 s, chains at +0.40 s exactly (the serialized cooldown). Per-tick travel smooth — the moveBlend application (reconstruction note 4 in `docs/spidey/MODE-ENTRY.md`) replaced what would have been a ~34-unit first-tick snap. Assertions pinned in `test/spidey-mode.test.mjs`. |
| 2026-12-19 | `fc33211` (`task/spidey-mode`, the applied-hook commit) | `npm run test:activity` | Debian 13, Node v24.23.0 | **Pass — 1084/1084** | Confirming run on the committed HEAD; clean tree before and after. |
| 2026-12-19 | `fb2c221` (`task/spidey-mode`, Phase 3a — the real grapple search) | `npm run test:activity` | Debian 13, Node v24.23.0 | **Pass — 1093/1093** (two runs: 1092/1093 then 1093/1093) | 1084 baseline + 9 net new (8 in the new `test/spidey-grapple.test.mjs` + the end-to-end tick re-pinned onto the synthetic city; the scaffold-point test retired with the scaffold). First run's single failure was `test/free.test.mjs`'s memory-timing assertion (`held()-before >= 32*MB` at line 19): passes standalone and on the clean HEAD re-run (1084/1084 stashed re-verify), flake under suite memory pressure, not code. New: `src/game/motion/spidey/grapple.js`; `attach.js` scaffold replaced by the search; shared-surface delta remains the same two `src/main.js` hook lines (mode now gets `geo:game.motor.geo`; `webTick` gets the motor itself). No contract file touched. |
| 2026-12-19 | working tree on 7a6f6e2 (Phase 3b — the character) | `npm run test:activity` | Debian 13, Node v24.23.0 | **Pass — 1103/1103** (first run 1102/1103: a stale `CHARACTER_PATHS[0]` order assertion in `test/spidey-mode.test.mjs`, updated in place for the anim-GLB-first drop order) | 1093 + 10 new (`test/spidey-character.test.mjs`: proxy fallback, loader path order, actions built only from baked clips, the driver's swing/end/ground/air/land states, crossfade weights, the end-clip hold through the fall, the follow contract, and the mode cycle with the character in the loop). New: `src/game/motion/spidey/character.js`; `mode.js` carries the serialized `ends` tables (styles.json) and syncs the character each fixed step; `attach.js` hands the motor's action/speed/yaw/velocity so the driver mirrors the shared state; `src/main.js` passes `scene` and stands the shared actor down when the GLB reports 'glb'. |
| 2026-12-19 | same tree | real-asset probe (`scripts/spidey_character_probe.mjs`, outside the repo: reads `out/spidey/spider-fuser-anim.glb` through `createCharacter` with Node browser-global shims) | Debian 13, Node v24.23.0 | **Pass (probe, not a gate)** | source 'glb' in 406 ms; 246 actions built (of the 338 baked — the manifest's generic-skip entries carry no duration and are skipped, by design); all 11 driver clips present; the skinned mesh found (`SpiderFuser_mesh`, 49 bones, 2,998 verts); one full drive cycle: Idle → Swing5 → SwingEnd3 once+clamped, held through its real 3.40 s, then the fall loop takes over; Sprint crossfade weight 1.00. The browser-asset path itself still awaits the asset-equipped machine (`out/pack.bin` gate). |
| 2026-12-19 | working tree on d8b5c25 (Phase 3c — the facing slerp) | `npm run test:activity` | Debian 13, Node v24.23.0 | **Pass — 1107/1107** | 1103 + 4 new (steerRoll pinned in `test/spidey-swing-math.test.mjs`; `targetFacingQuat`'s LookRotation basis, its roll banking the up about the forward, its degenerate null; and the mode-level convergence test — the character's facing eases onto the arc's target with no first-tick snap). The mode's `swing` event now carries `facing` (the unit the slerp chases). Probe on the synthetic city: the facing angle to the arc target reads 1.570 rad at attach, 1.531 (tick 10), 1.267 (30), 0.821 (60) — the moveBlend*7*dt ramp, released at tick 78 by tension. `src/game/motion/spidey/swing-math.js` gains `steerRoll` in stepSwing's return (gain * steerRollScale * degToRad, the same instantaneous gain the yaw integrates); `mode.js` builds Unity LookRotation(ropeDir projected off the tangent, ropeDir) * roll and slerps the character root at moveBlend * 7 * dt; `character.js`'s `face()` slerps the glb root (proxy: no-op). No contract file touched. |
| 2026-12-19 | `e2d62b8` (`task/spidey-mode`, Phase 3 complete — 3a + 3b + 3c) | `npm run test:activity` | Debian 13, Node v24.23.0 | **Pass — 1107/1107** | Confirming run on the committed HEAD; clean tree before and after. The branch carries 8 commits over the pushed `origin/task/spidey-mode` (4ea1391); deltas bundled offline for the owner to push (the pasted tokens stay revoked-recommended; no authenticated git has run in this sandbox). |
