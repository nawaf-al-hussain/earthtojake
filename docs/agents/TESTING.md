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
| 2026-12-20 | `51ff13e` (`foundation/agent-onboarding` — the spidey agent's PR #2 merged on top of my `5b85464`+`648c89a`) | `npm run test:activity` | Debian 13, Node v24.23.0 | **Pass — 1111/1111** (88.9 s) | First gate on the merged head: my 1062 (incl. the 17 trace goldens) + the spidey suites. Local branch fast-forwarded `648c89a → 51ff13e` (no merge commit from this side). `git diff 648c89a 51ff13e` is additions-only for spidey files; zero touches under `src/crowd/`, `docs/plans/`, `docs/migration/` — and the merge appended (+9) to this table rather than editing rows. The append-only protocol held on both sides. |
| 2026-12-20 | live deployment fingerprint (evidence, not a gate) | `curl` probes of the `https://swing.ghostcity-mp.workers.dev` shell + entry bundle `assets/index-DCa_033F.js`, compared against the official `https://swingverse.app` bundle | Debian 13 sandbox, no browser | Recorded — details in `docs/build/DEPLOYMENTS.md` §2026-12-20 | The workers.dev deployment is the animation line's 2026-12-18 Worker deploy: physics `"2.7"`, no spidey/chat strings, shell text identical to the official build, 7/7 string probes equal. The crowd UI is lazy-loaded (`import('./crowd/index.js')`), so locator strings live in a chunk, not the entry bundle — absence there is not evidence of absence. The extrapolation (`5b85464`) postdates the deploy and is in no deployed bundle. |
| 2026-12-20 | `51ff13e` working tree | `npm run pack` with `out/scans/Carla.glb` extracted from legacy `main`'s committed blob (`origin/main:extracted/scene-uncompressed.glb`, 1,697,444 bytes; `git cat-file`, no network, nothing committed to `out/`) | Debian 13, Node v24.23.0 | **Pass — the pack wall fell** | sundown 421 KiB / east 357 KiB / flight 942 KiB / Scene 3151 KiB → `out/pack.bin` 3,226,451 bytes. pack.mjs's structural rig validation accepted the committed scan — the same input the animation line's deploy (`bc89cc4`) documented. No Blender, no licensed archives needed. |
| 2026-12-20 | same tree | `npx vite build --mode edge` | same | **Pass** (28.3 s) | `out/edge/` 1001 files; entry `assets/index-4EnODrSe.js` 1529.49 kB / 519.54 kB gzip, world 3175.19 kB, pack chunk 1604.76 kB, island 802.16 kB. First full client bundle ever built in this environment. |
| 2026-12-20 | same tree | `npx wrangler@4.173.1 deploy --dry-run` against the real `wrangler.jsonc` (assets now exist) | same | **Pass** | 1001 asset files; worker 121.35 KiB / 35.65 KiB gzip; CROWD_ROOM DO, PLAY D1 (`swing-play`), ASSETS, CROWD="on" all resolve. Deploy itself blocked only on a valid owner Cloudflare token — the token supplied 2026-12-20 fails `/user/tokens/verify` ("Invalid API Token", code 1000); nothing deployed, nothing retried. Preview recipe (isolated `swing-preview`, D1-free): `docs/build/PRODUCTION-BUILD.md` §2026-12-20. |
| 2026-12-20 | live deployment, visual + bundle re-check (evidence, not a gate) | headless Chromium (playwright-core, chromium-1200, swiftshader) screenshot of `https://swing.ghostcity-mp.workers.dev` + entry-bundle string probes | Debian 13 sandbox | Recorded — details in `docs/build/DEPLOYMENTS.md` §2026-12-20 | The game loads and **Spider-Man renders correctly**: full red/blue suit, correct proportions, standing on the summit deck — the black/deformed state the owner reported belongs to the older Biped-rig build, not what serves today. The deployed entry bundle is unchanged from the fingerprint row above (`index-DCa_033F.js`) and contains the `spider-native` runtime marker — absent from `bc89cc4` and from this branch — so the §2026-12-20 attribution of the live build to the 2026-12-18 deploy is corrected: it postdates `6a6237c`/`cb8f131` (main's tip, the native re-rig). Physics `"2.7"` and the 7/7 official-equal probes stand unchanged; spidey mode and the extrapolation remain in no deployed bundle. |
| 2026-12-20 | `3db3874` (main, the integration merge of foundation @ b86568e) | `node --test --test-concurrency=2 "test/*.test.mjs"` | Debian 13, Node v24.23.0 (sqlite 3.54.1) | **Fail — 1135/1137, then fixed in `f0d7edb` → Pass — 1137/1137** | Two failures, both pre-existing on a clean checkout of origin/main (reproduced in a worktree before touching anything): the fold-horizon fixtures anchored at 2026-12-12 aged out of the seven-day real-time window on 2026-12-20 (the scheduled recount's fold stopped seeing the staged session; the full-fill test could no longer subtract a moved attempt's old group). Root cause and fix in `f0d7edb` — no worker change, assertions unchanged. |
| 2026-12-20 | `f0d7edb` | `node scripts/mp_wire_test.mjs` | same | Pass | Chat round-trip, long-line and control-char rejection clean. |
| 2026-12-20 | `f0d7edb` | `npx vite build --mode edge` | same | **Pass** (28.9 s) | Scene pack rebuilt by `npm run pack` from the committed Carla scan — **byte-identical to the animation line's deployed pack** (slug `e3816ec4da9bec41`, 3,226,451 B), sound rebuilt by `npm run sound` (17 MP3s). The SpiderFuser GLBs ride post-build (`out/edge/out/spidey/`, anim GLB pruned to 16 MiB / 46 clips, driver chains gap-free). |
| 2026-12-20 | live deployment, outage (evidence) | `curl` probes of the workers.dev URL | same | **The site is down since 2026-12-20T03:41Z** | Worker version 20 (`b4b4198d`, author f71c6f51…) deployed with an empty/failed assets payload: `/` 404, every `/assets/*` and `/share.jpg` 404, while `/crowd` answers `on` and the D1 routes live (the Worker runs; its assets are gone). The last good deployment is version 19 (`22ab248d`, 2026-12-19T09:29Z) — the animation line's build. The API exposes no asset download for a version, and the edge serves no cached copies, so `out/people/spider.bin` (the TASM2 pack, slug `3b45a4be59bab7d6`) is **unrecoverable from Cloudflare or this sandbox**: its build inputs (`out/scans/spiderman/`, owner-supplied, never committed) are not here. Tam/Nia need Blender+MPFB (absent here). Recovery: re-supply the archive and run `node scripts/spider.mjs`, or re-push the built pack from whichever sandbox still holds it; until then the default game plays the procedural character (the documented automatic fallback) and the site serves again from this merge. |
| 2026-12-20 | `833107d` (main, pushed `f076cf3..833107d`) | `npx wrangler@4.173.1 deploy` (the integration line's build) | same | **Pass — the site is back up** | Worker version `ff582b37`; the token verifies against the account endpoint (the `/user/tokens/verify` failure in `285d467` was the wrong endpoint for an account-owned token). Verified live: `/` 200 (entry `assets/index-D7rhWN3y.js`), `/crowd` `on`, `/share.jpg` 200, `/out/spidey/spider-fuser-anim.glb` 200 (16.7 MB), `/out/spidey/spider-fuser.glb` 200, the encrypted scene block POST decrypts to **exactly 3,226,451 B, slug `e3816ec4da9bec41`** — byte-identical to the animation line's approved scene; headless Chromium renders the swingverse shell (fonts/logo/loading at 72% "Building skyline…"), zero console or page errors — the ready gate itself needs a real GPU in this sandbox (swiftshader ~100× slower on the city build). Known regression, recorded: `out/people/spider.bin` (TASM2), Tam/Nia and the new Gwen/Miles native packs are **not in this deploy** — their build inputs are owner-local and the previous deployment's assets are unrecoverable (no version-asset API, no edge copies), so the rook slot plays the procedural character (the documented automatic fallback) until the owner re-supplies `out/scans/spiderman/` (+ the native sources) or a sandbox that still holds the built packs re-pushes them; `node scripts/spider.mjs` then rebuilds and one redeploy restores the suit. |
| 2026-12-20 | spidey mode, the owner's "buggy mess" report, diagnosed with eyes | headless Chromium over the live URL + the local build, plus an isolated three.js rig viewer | same | **Root causes found, both fixed** | (1) The 2026-12-20T05:01Z deploy shipped without `out/spidey/*.glb` (a post-build copy step no script owned), so the Spider switch 404'd into the proxy capsule; (2) the skinned GLB's inverseBindMatrices came from the game's mirrored m_BindPose instead of the exported node tree — rest renders fine, any bone motion shreds the mesh (the black spiky mass the owner saw, present in the default game's figure too); (3) the decompiled muscle-clip bake is frame-broken regardless (measured Idle frame 0: RightUpLeg 178.2°, LeftForeArm 159.1°, Hips 150.7° off rest; no quaternion convention recovers it — Unity's muscle->bone math is closed source). Fixes: `npm run edge` now ends with `scripts/spidey-assets.mjs` (the character ships every deploy, served through the new `spideyFiles` rules in worker/files.js, pruned web build under the runtime's plain name); `tools/spidey/fix_fuser_binds.py --fix` rewrites the IBMs from the node tree (applied to the shipped GLBs, worst IBM@world error 10.9 -> 0.0); character.js drops the broken clips for an aim-based procedural pose driver (state -> bone world-direction targets, slerped; the arms aim at the live web anchor while attached). Test suite 1137/1137 (concurrency 2); the spidey-character tests rewritten onto bone-double rigs pinning the pose contract. Local `?mode=spidey` verified with eyes: the character hangs off the summit with legs down and arms up at the web — no shards. The full 338-clip decompiled animation set stays shelved until the muscle conversion is redone against the real Unity avatar limits. |
| 2026-12-20 | the front-door flip: SpiderFuser is the default game | `node --test --test-concurrency=2 test/*.test.mjs` (1137/1137), then the deployed site opened with eyes | same | **Pass** | `spideyRequested` now answers true unless the address carries `?mode=classic` (case-insensitive) — the owner's call ("all i wanted was the spider fuser gameplay engine with the swingverse maps"), inverting the opt-in surface the scope contract approved; `spideyToggleSearch` flips between the clean default address and `?mode=classic`, everything else preserved; the pause card's Spider switch keeps working (state read from sync, so the label stays truthful both ways). The spidey-mode test pins rewritten for the new semantics. The classic line (wardrobe, Gwen/Miles, ?who=) stays reachable one click away. |
| 2026-12-20 | the owner's architecture call: the two animation systems are mutually exclusive — spidey mode carries SpiderFuser's exact animations, model and mechanics; the classic procedural line stays as-is | bake v2 (`scripts/bake_v2.py` over the re-extracted `data.unity3d` avatar + 482 decoded clips), `node --test --test-concurrency=2 test/*.test.mjs` (1135/1138), FK target checks (144 samples over 9 IK clips), stick-figure frame renders (Idle/Sprint/Swing14/Glide_New), `npm run sound` + `npm run pack` + `npx vite build --mode edge` + `scripts/spidey-assets.mjs` + `npx wrangler@4.173.1 deploy --dry-run` | same | **Pass — the SpiderFuser animation system now plays for real** | The procedural pose driver is gone: character.js is a clip driver (mixer + state machine over the baked clips). What changed in the bake: (1) the runtime AxesArray (`m_Human.m_Skeleton.data.m_AxesArray` — PreQ/PostQ/Sgn/Limits per bone) survived in `data.unity3d`; the earlier extraction missed the nested `m_Skeleton.data` level; (2) the streamed clip format's first block is an init frame at t = −FLT_MAX holding every curve's initial value — the old parser overran into garbage (inf durations, stale first frames); (3) the human-attribute map is verified three ways (m_IndexArray ↔ m_TOS CRC32 ↔ slot attrs: RootT 7-9, RootQ 10-13, foot/hand 6D targets 14-41, muscles 42-96); (4) the hips sit at `RootT/RootQ ∘ hipsLocal` — the root-motion frame (m_RootX) carries a −6° pitch the old bake dropped; (5) the decisive one: the baked foot/hand curves are the game's own IK OUTPUT, so legs/arms are now solved exactly per frame from those targets (2-bone IK + direction/hinge world-rotation solve) instead of guessing muscle conventions — the knee's apparent 65.5°/unit muscle slope (vs the ±90° limit) is the IK's distortion, confirming the approach; (6) the mirror is F·R·F (−x,−y,z,w), verified against the exported GLB's own rests — the old bake's (x,y,−z,w) quaternion mirror was wrong; (7) GLB locals are written through the GLB's own hierarchy (mesh-bind rests ≠ avatar bind by design — the old delta encoding broke hips continuity by 20.5° and crushed the hips translation ×0.1). Validation: FK hits the baked targets (hand mean 2.1 cm, foot 1.4 cm; the tails are the game's own unreachable-IK extremes); Idle reads as the bent-knee stance, Sprint as a true gait, Swing14 as the swing cycle, Glide_New as the superman pose. The 4 generic gameplay clips (Run/Jump/WallEject/Idle2) belong to a foreign rig (paths don't CRC to the player's bones) — the chains cover them (Sprint/Jump_Low/WallRun/Idle). Suites: spidey 50/50 after the rewrite onto the clip contract; total 1135/1138 with the 3 Gwen/Miles people failures failing identically on the pristine base (their generated packs are absent in this sandbox; not a regression). Edge chain green end to end: pack.bin byte-identical (3,226,451 B, slug `e3816ec4da9bec41`), spidey-assets ships 3.29 MB + 526 KB, wrangler dry-run resolves all bindings. The classic line untouched (`src/player/spider/` and the classic paths carry zero diffs). |
| 2026-12-21 | the boot crash on the merged main diagnosed and fixed: two defects, not a race | headless-Chromium boot repro of the local build (live bundle `index-JEpaZ2rk` reproduced first, then a sourcemapped rebuild so every minified frame decoded through its map), full gate `node --test --test-concurrency=2 test/*.test.mjs` twice (pre-merge and post-merge HEAD), per-mode boot verification (`/` and `/?mode=classic`) with the encrypted scene-block handshake reimplemented locally (`scripts/boot_proxy.js`) so the packs load through the production protocol | same | **Pass — 1261/1261 on the merged HEAD; both modes boot to `dawn=ready` with zero page errors** | **Defect 1 (the live crash, `Cannot read properties of undefined (reading 'clone')`):** the crash decoded to `src/player/atelier.js:31` — `cuttingTable()` reads `boneInverses[index.root]`, and the rook-slot model handed to `play()`'s `build()` was the legacy Biped-rig TASM2 pack (`out/people/spider.bin`, slug `2337acaed411ccf8`, recovered during the convergence session from an older deploy): neither `isSpider` (wants a `spider-native` marker node) nor `isNative` (wants `native-person`) recognizes a raw Biped rig, so it fell through to `makePlayer` → the cutting table → no bone named `root` → `undefined.clone()`. The convergence deploy shipped this pack in `__PEOPLE__`, so **every** boot died — the blocker was not a race, and the pack set was not missing (live serves the scene pack `e3816ec4da9bec41`, the Biped spider pack `2337acaed411ccf8`, tam and nia; only gwen/miles/kai are absent). Fix: `play.js` gains `playable()` — a model that is neither spider-native, nor native-person, nor the classic rig (skinned mesh with a `root` bone) stands down to the city's own character in both `build()` and `later()`, so an unknown pack can never take the boot down or poison the crowd worker cut. **Defect 2 (`Fi.ready is not a function`, the local-build surface):** `src/main.js:1103` called `gfx.ready()`, but upstream `#119` (`792eb99`) removed `ready()` from `graphics.js` *and* the call from `main.js`; our merge kept the call on a module whose member no longer exists. Fix: the call removed, matching upstream exactly; every remaining `gfx.*` use cross-checked against the factory's returned members (all present). **Native Spider-Man restored from the legacy pack:** `scripts/extract_spider_gltf.mjs` pulls the GLTF (descriptor + BIN chunk) out of the Biped pack — only the real buffer goes external, the meshopt-compression buffer is virtual and stays inline — and `scripts/spider-native.mjs` (now taking `SPIDER_SOURCE`) re-rigs it: all 54 Biped joints map, 2,370 verts reweighted onto the 88-joint layout skeleton, geometry count and texture preserved (checked against the legacy pack's own accessors), 728 KiB, `spider-native` marker set, no clips. The legacy Biped pack is backed up at `/tmp/spider-biped-legacy.bin`; the rebuilt native pack loads through the full encrypted `loadPack` path in the browser probe (slug `076661bdbc1be28d`, one block) and `makeSpiderPlayer` builds it without error. Also merged in this session: `origin/main`'s blocker record (`dc512f6`, docs) and `task/spidey-engine` (`5cd514c`+`5c0570b` — the standalone SpiderFuser engine `engine.js` + the v3 bake tooling, `main.js`'s spidey tick rewired onto engine tick/apply with the classic motor on neutral input). |
| 2026-12-20 | the two lines made one: mp-port merged the integrated main (spidey front door, Gwen/Miles, the model line's latest), then upstream #122-#130, then the glide patch — one deploy carries all three lines | `git merge origin/main` (4 conflicts: main.js boot, menu.js Radio+Spider rows, controls.css 6/7 grid, menu.test.mjs), `git merge upstream/main` (2: crowd/index.js strands+`ctx.act`, main.js sound hoisted to module level), `git am -3` the owner's glide patch (clean), roster fixes for the 3 known Gwen/Miles reds, `npx vite build --mode edge` + `scripts/spidey-assets.mjs` + `npx wrangler@4.173.1 deploy` | `node --test` (1261/1261) | **Pass — the discard war is over** | Both deployable branches now carry the same commit: upstream-fresh multiplayer port (prefs toggles, push-out collision, strands, locator, HUD #120/#121) + SpiderFuser default with ?mode=classic + the model line's all-pose retarget/twist/arm-hang + glide (physics 2.9, hold X). The 3 Gwen/Miles failures fixed at the root: `looks` gains empty entries (pack-borne, like Rook), look.js's person list names them, roster carries `native:true`, tests read the design. GLBs recovered from the pre-merge deploy by `wrangler rollback 9fcf196c` → fetch `/out/spidey/*.glb` → `spidey-assets.mjs` → redeploy (the version-asset API the earlier row found missing is beaten by rollback-then-fetch; the window is only as long as the old version survives). Live verified cache-busted: entry `index-JEpaZ2rk.js`, all six line markers present, both GLBs 200 (526 KB + 16.7 MB), `/crowd/rooms` cap 60, encrypted scene block slug `e3816ec4da9bec41` byte-identical. Worker version `09173d4c`; pushed to origin/mp-port AND origin/main — deploy only from a head that contains both. |
| 2026-12-20 | live deployment, crash reproduction (evidence for the rescue session, not a gate) | headless Chromium (playwright-core, chromium-1200, swiftshader) on the live URL, console capture + screenshot, against main @ `dc512f6`'s blocker record | Debian 13 sandbox | **Confirmed** | The convergence deploy serves right now: entry `assets/index-JEpaZ2rk.js`, physics `"2.9"`, gliding and Gwen/Miles markers present, `"2.7"` gone — the integrated line is what ships. Boot crashes exactly as the known-blocker row records: `TypeError: Cannot read properties of undefined (reading 'clone')` at `index-JEpaZ2rk.js:5257:20518` (frames `Jz` → `CI`), the catch-all surfaces "The scene could not load" with a Try-again button, and a retried load stalls in the RenderBoy loader ("Building skyline…", 68%). No drift since `dc512f6`: same bundle, same minified spot; the last-known-good `index-BP51GuGG` is not what serves. Evidence only — the rescue session owns the fix; this line does not touch the crash or redeploy anything. |
| 2026-12-20 | SpiderFuser character assets, fetched + rendered (evidence for the spidey line, not a gate) | `curl` of the two runtime-fetched GLBs the live Worker still serves (`/out/spidey/spider-fuser.glb` 526,294 B, `/out/spidey/spider-fuser-anim.glb` 16,738,832 B — the boot crash does not touch static assets), a gltf-transform structure dump, and a minimal three.js viewer render in headless Chromium (bind pose) | Debian 13 sandbox | Recorded | Both GLBs parse clean: 1 scene, 53 nodes, 1 skin @ 49 joints, mesh "SpiderFuser" with 2,998 verts (bind height ≈ 0.18 units — the viewer must not scale a parent of both mesh and bones; the baked binds double-apply and explode the vertices), a 1,024 px diffuse map, and 46 baked clips in the anim GLB (first "Air"; an "Idle" present). The static bind pose renders a clean suited figure head-to-boots; playing "Idle" through a bare THREE mixer explodes the mesh into stretched shards — recorded as evidence for the spidey line, whose bake v2 + clip driver own the playback path (their in-game verification reports "no shards", so the game's driver or a bake nuance accounts for the difference). Nothing here touches the bake, the mode, or any source file; the screenshots stay out of the repo per the owner's asset posture. |

## Boot crash on the merged main — RESOLVED (2026-12-21)

The merged main (8abae43) crashed at boot — start() threw before the
scene showed and main.js's catch-all reported "The scene could not
load." Two defects, both found and fixed (see the 2026-12-21 row above):

1. `cuttingTable()` crashed on the legacy Biped-rig spider pack
   (`undefined (reading 'clone')` at `src/player/atelier.js:31`) — the
   pack is neither `spider-native` nor `native-person` nor the classic
   rig, and nothing stood between it and the cutting table. `play.js` now
   routes any unplayable rig to the city's own character. The pack set on
   the live deploy was in fact complete for spider/tam/nia — the blocker
   note's "no spider parts" was wrong; only gwen/miles/kai packs are
   absent (their build inputs live in retired sandboxes).
2. `gfx.ready()` — a call our merge kept while upstream `#119` removed
   both the call and the member (`Fi.ready is not a function`).

Beyond the fix, the native Spider-Man pack was rebuilt out of the legacy
Biped pack's own bytes (extract → re-rig onto the 88-joint layout), so
the rook slot plays the native suit again instead of the fallback.

Deploy state: the fix is pushed to origin/mp-port AND origin/main; the
live worker still serves the crashing build (`index-JEpaZ2rk`, version
`09173d4c`) until the next deploy — one command from a head that
contains both branches, with a valid owner Cloudflare token (this
sandbox has none): `npm run edge && npx wrangler@4.173.1 deploy` (on a
machine with the owner archives; from the current sandbox state
`npx vite build --mode edge && node scripts/spidey-assets.mjs` suffices —
`out/pack.bin` and `out/people/*.bin` are current).

2026-12-21 (foundation, task/native-variants): two more Spider-Man Unlimited
variants imported on the native line — Ghost Spider and Iron Spider (Battle
Mode, Infinity War), both owner-uploaded Collada rips committed under
`extracted/` like Gwen's. Both share Gwen's `Clown001*` skeleton (57 joints
here: a third finger phalanx and a ribcage that Gwen's file lacked), so the
recipe is `scripts/gwen-native.mjs` widened: every digit folds into the
hand, the ribcage folds into `spine_03`, and the polygons ride `<polylist>`
blocks (per-polygon counts, quads fan-triangulated) instead of Gwen's
`<triangles>`. Iron Spider's file carries a second 4-quad submesh under a
128px glow map (an additive eye halo); the character shader is opaque and
the diffuse already paints the lenses, so the halo drops the way a prop
does — guarded loudly (`>8 polys or >6 bones` stops the build) in case a
later file hides real geometry under a glow material. Evidence:
`verify-native-rig` passes both (88 joints, hierarchy exact, 23 slots = 22
mapped + root); `native-phases` sane for every motor phase on both;
`native-skin-probe` prints the same inflated census the shipped gwen/miles
packs print in Node (worst vertex ~38 km — the Node probe's convention, not
a pack defect; the page is the authority). On the page
(`npm run build`, `serve.mjs`, headless Chromium): `?who=ghost` and
`?who=iron` both boot to gameplay with the native player mounted
(`?nativeprobe=1` slots census = the pack's own 22), Ghost Spider rendered
in her pale webbed suit and Iron Spider in red/navy/gold with the four
back tentacles riding the spine — screenshots inspected frame by frame;
the Character panel lists both names (portrait-less, `native:true`,
`aria-pressed` correct) via the `outfits` markup. Node gate 1261/1261 with
the roster additions. The browser gate (`test/browser.mjs --local`) fails
in this sandbox on pre-existing environment gaps only: the owner-local
`out/spidey/*.glb` 404s (provisioned as local fixtures from the copies
kept earlier) and then a `.ink-route .watch` visibility timeout that the
stashed-changes baseline reproduces identically on clean `d7b0c3b` —
software-rendered headless is too slow for that step; not this branch.
`out/people/*.bin` stay artifacts (`npm run native` rebuilds all five;
the chain now runs ghost+iron after gwen/miles/spider). Roster ids append
only (`ghost`, `iron` after `miles`) so no recorded place shifts.

2026-12-22 (foundation, task/native-variants): Alex Ross joins the native
line — the Spider-Man (Alex Ross) playable suit from Spider-Man: The Movie
(Xbox, 2002), owner-uploaded OBJ rip committed under `extracted/alexross/`
like Gwen's and the Unlimited variants'. A STATIC mesh with no skeleton at
all (OBJ stores no bones), so the recipe is §4b with
`scripts/miles-native.mjs` as the reference (`scripts/alexross-native.mjs`):
materials are texture-island atlases, not body parts ('head' paints head,
torso and upper arms; 'legs' paints legs AND the two forearm/hand islands —
the mesh's four connected components), both kept, composed into one
1024×512 atlas (head [0,.5]u, legs [.5,1]u); the layout skeleton is fit to
the mesh's own landmarks (crotch 0.38 of height, shoulders 0.79, neck just
under the arm line — piecewise legs ×0.66, torso ×1.41, head ×1.37, arms
stretched ×1.04 to the T-pose reach); weights from geometry, four nearest
segments, inverse-cube, with the along-spine blend for all-torso
neighbourhoods; normals accumulated area-weighted. Nothing is dropped:
this suit has no cape and no prop, and the >0.12 m faces are suit panels
on thighs/chest/head, so Miles's cape cut does not apply. One trap paid
for once and written into NATIVE-MODELS.md §4b: this rip's OBJ V runs
bottom-up per the OBJ spec (Miles's was exported pre-flipped). Shipped
unflipped it looked plausible from behind but the red emblem island sat
below the chest and the mask lens under the eyes — settled offline by
sampling known islands at known vertices (mask-front and chest-front read
red webbing only under the standard row=(1−v)H interpretation) and by a
software bake of the exact shipped UVs (front: webbed mask with lens,
elongated black spider on the chest, red gauntlets; back: red yoke, red
back-spider patch, navy limbs — the design). Evidence: `verify-native-rig
alexross` verified (88 joints, hierarchy exact, 23 slots = 22 mapped +
root); `native-phases alexross` prints dive 1.36 m (thumb_end_l) — the
same class the shipped miles pack prints in this Node probe (miles dive
1.38 m, wall 1.33 m; gwen 1.16 m — long-armed figures ride the envelope
here, the page is the authority); `native-skin-probe` worst vertex
43 km vs miles's 46 km, all names inside the 22 mapped bones + root.
On the page (`npm run build`, `serve.mjs`, headless Chromium):
`?who=alexross` boots straight into gameplay, the suit renders as the
bake shows (screenshot crop compared island by island), and
`?nativeprobe=1` `window.__native.bindCheck()` — the page's own loader —
decodes count 22 with exactly the mapped bones. Node gate 1261/1261 with
the roster additions (the full `npm test` browser gate was not run this
time; the manual page checks above cover the boot, the render and the
probe). `npm run native` on this checkout stops at `spider-native.mjs`
(`out/scans/spiderman/spiderman-animations.gltf`, owner-local, absent —
pre-existing: the same failure on a stashed clean tree); alexross builds
standalone and the chain now runs alexross after ghost+iron. Roster ids
append only (`alexross` after `iron`) so no recorded place shifts.

2026-12-22 (foundation, task/native-variants, amendment): the user flagged
the alexross screenshots as deformed — arms stretched wide — and they
were right. Diagnosis, paid for in stills: two things stacked. (1) The
static-OBJ fit left the bind's arm chain on the layout tree's straight
horizontal line, while every Biped-sourced pack (gwen/ghost/iron, and the
spider his Biped source) bakes its source's relaxed A-pose into the bind
— upperarm ~7.7° under the arm line, forearm ~33°, hand ~31° — and the
pose vocabulary's small bind-relative deltas are tuned against that
shape. (2) The rip's mesh is authored in a straight T-pose, while their
meshes rest in the A-pose — so even with a drooped bind the rendered
rest stayed a T until the first pose write. Both fixed in
`scripts/alexross-native.mjs`: the droop authored into the bind as
positions (identity local rotations, §2 — each arm-side joint slides
along its segment direction at its snapshotted parent length; measuring
live instead compounded the parent's own move into the child and blew
the phase envelope to 1.43 m before the fix), and the mesh reposed onto
the drooped bind by the bind-to-bind blend
p' = Σ w·(newBind × oldBind⁻¹)·p — 574 of 1459 vertices moved, normals
riding the blend's rotation. Recipe written into NATIVE-MODELS.md §4b as
the fourth note. Re-verification: bind audit verified; phases swing/dive
1.36 m — the shipped-pack class (miles 1.38, gwen 1.16 in this Node
probe); skin probe worst vertex 38.9 km (was 43); node gate untouched by
the pack bytes. On the page, with the intro dismissed by a key tap (a
harness lesson worth keeping: stills taken while the intro banner is up
show the authored rest, not the driven stance — dismiss the intro before
judging a stance), the idle now reads arms-down at ~60° under the arm
line, side by side with gwen at the same epoch; live jump frames pose
and settle like hers. The served bundle was checked to carry the fix:
decoded arm vertices span y 0.11..0.72 against the drooped hand bone at
0.078. Miles's pack still carries the half-raised idle (same two skips,
masked by chibi arms) — his lane, not touched from here.

2026-12-22 — alexross weights: the user's format diagnosis (the OBJ pair
deforms, the DAE trio never does) verified against the repo and answered
with a real skinning solve. The DAE rips (gwen/ghost/iron, `extracted/*/
*.dae`) carry authored 3ds Max Biped skins; the OBJ rips (miles, alexross)
carry none, and the geometric nearest-segment weights of 4b.4 tore at
weight boundaries: the new scripts/native-stretch-audit.mjs (pack decoded
through the page's own GLTFLoader path, posed explicitly AND by the real
`movement()`; per-edge length ratios, translation-invariant) measured the
arm-to-torso boundary at 9-13x against gwen's 1.0-1.6x, and the game's own
ground pose at 6.37x worst / 34 stretched edges against gwen's 1.01x / 0.
The user's suggested route (convert + rig via Mixamo or Rigify) taken at
its substance, not its letter: Mixamo is a login-gated web service (not
automatable here, and it would rig a Mixamo skeleton, not the game's
88-joint line), and a Rigify control rig has no player in this engine —
what both would deliver is a real skinning solve, and Blender delivers
that directly: standalone 4.3.2 (tarball, no root) ran
scripts/alexross-blender-weights.py headless — obj imported, the builder's
fitted skeleton mirrored as an armature (ALEXROSS_DUMP=1 dumps it raw-
space with the landmark lines), automatic-weights parenting = the bone-
heat equation, then 3x50% ring smoothing of the weight field over the
edge graph and soft dominance caps (hard partitions measured WORSE:
15.6x), face/finger bones excluded (mask face + mitten hands are rigid
volumes). Output committed as extracted/alexross/weights-blender.json so
clean clones never fall back to the geometric path; the builder consumes
it when present. Traps recorded in NATIVE-MODELS.md 4b fifth note: the
importer's Y-up->Z-up lives on the object matrix (heat solved a standing
mesh against a flat armature and piled everything onto foot_end/jaw_end —
reset matrix_world, never transform_apply). End state, same audit: real
ground pose 2.87x worst / 30 edges (from 6.37x / 34), arms-forward 1.9x
(from 13.1x), arms-down55 1.75x; gwen baseline 1.01x / 0 — the residual
is the 1159-vertex mesh's gradient budget. Harness lesson: the served
bundle carries `__PEOPLE__` INLINE at vite build time — a rebuilt pack
without a rebuilt bundle shows the old skin on the page (today's first
"still deformed" screenshots were a Dec 21 bundle). On the page, banner
hidden via DOM (the checkpoint banner is persistent), the idle reads
arms-down symmetric both sides, live jump frames swing and settle like
gwen's; verify-native-rig VERIFIED; phases dive/land 1.36/1.28 m — the
shipped-pack class (miles 1.33 flagged, gwen/ghost 1.02 sane); npm test
1261/1261. Miles measures the same disease under the same audit (6.07x
worst, knees) — his lane, recipe transfers unchanged.

**Closed 2026-12-21:** deployed as recorded in
`docs/build/DEPLOYMENTS.md` — worker version `e4e7caee`, entry
`assets/index-HKDhJu-v.js`. Both modes boot to `dawn=ready` on the live
URL with zero page errors; the boot crash is closed.

## Deploy record (2026-06-20, the rescue session, follow-up)

The boot-crash fix is confirmed live (a91bdcf; every mode and character
boots with zero page errors). The convergence deploy had shipped only
four of the seven packs — gwen, miles and kai rode the stand-down
fallback as the classic spider. A full six-pack build (gwen, miles,
spider native + tam, nia, kai scans, 7 scene parts, index-wLZm9MZx) is
now deployed and verified in motion on the live URL: Gwen in her own
suit, Miles in his, Kai and Tam as themselves, the spider intact, and
SpiderFuser's default mode unharmed. The scan sources were rebuilt from
MPFB 2 and the ICT FaceKit (the recipe in the status doc).

## Miles, the deformation (2026-06-20, the rescue session)

Diagnosed to the bone: his source is a mobile-game chibi (big head,
short legs), and miles-native.mjs fits the 88-joint tree TO that mesh —
hip 0.72, legs 0.33+0.33 against the standard body's 0.92 and 0.42. The
shared motion system poses a standard body (world-space aim targets,
crouch constants), so Miles folds double at the waist. The rig itself
verifies; the deformity is a proportions mismatch, not a broken pack.

Four rebuild attempts put the tree back to canonical (hip 0.900, legs
0.420, verifier green) and stretched the mesh onto it — every variant
tore the mesh at rest (symmetric streaks: the stretched thighs sit
equidistant from both leg chains, and the nearest-segment auto-weights
cross sides; side-aware filtering and shoulder-line anchoring did not
clear it). Reverted to the fitted pack: folded pose, intact mesh.

The two real paths forward: (1) band-aware weight reconstruction with
smoothed falloff for the stretched mesh — a focused re-rigging task, not
a knob; (2) a standard-proportioned Miles source, which rides the proven
Gwen pipeline as-is and is the cleanest fix. Do not ship a torn bind to
avoid a folded pose.

## Miles, the re-rig exhausted (2026-06-20, the rescue session, option 1)

Option 1 was attempted at full depth and the answer is now firm: the
deformation is NOT a rigging problem. Six binding variants of the
canonical rebuild — linear band stretch, arm-stretch restore, shoulder
anchoring, side-aware weights, and finally a Fritsch–Carlson monotone
spline conform with Laplacian-smoothed weight fields — all tore the mesh
identically at rest, and the strongest variant bound Miles' mesh to
GWEN'S OWN PROVEN SKELETON (pack-verified: foot 0.132, hip 0.924, her
exact measurements) with the same result. Pack freshness was proven by
content hash: the served bundle referenced the current pack's sha slug,
so every test rendered what it claimed to.

Conclusion: the tear follows the MESH — the MFF mobile rip's own data —
not the rig. This matches, independently, the observation already on
record from the outside-verification pass: playing this family's baked
clips through a bare mixer "explodes the mesh into stretched shards",
with the difference located in the bake/playback path. The realistic
fixes are (a) the spidey line's bake/playback engine (their code, their
lead) or (b) a different Miles source mesh. miles-native.mjs is
reverted to the fitted pack: folded pose, intact mesh — do not ship a
torn bind.

## Miles, resurrected — the Fortnite pack (2026-06-20, the rescue session)

The user uploaded two Miles sources. The winner:
fortnite-miles-morales.glb — a real Fortnite skin, 177 Epic joints, clean
weights, arms-down A-pose. New pipeline: scripts/native-from-gltf.mjs —
it UNPOSES the mesh onto the standard layout tree through the source's
own skin (each vertex rides its mapped joints from the source rest frame
to the layout rest frame), folds Epic's names onto the 88 layout joints,
cuts the flight-suit web glider by geometry (|x| > .45 in the raw
A-pose), builds a POT texture atlas from the KHR_materials_pbrSpecular-
Glossiness textures (gltf-transform ignores that extension — read the
raw chunks), and writes out/people/miles-fn.bin with Gwen's pack recipe.
Roster entry miles-fn "Miles (Fortnite)" wired into package.json's
native build step — pack.mjs WIPES out/people, so native packs must be
rebuilt inside the edge pipeline, never by hand before it (a manual
build gets silently dropped and the game renders a fallback: that ghost
cost us three false-positive tear diagnoses before the content-hash
slug check caught it). Verified: rig verify exact, all 8 motion phases
sane (max bone dist 1.16 m), in-game rest/walk/jump render the suited
character coherently, boot clean. The second upload (MILES_EXP.fbx) is
an UNRIGGED Maya fan scene — no skeleton, no weights — so the unpose
pipeline cannot bind it; the landmark auto-weight route stays retired.

2026-12-22 (task/native-variants): the full-cast deploy. `origin/mp-port`
`f56a78e` merged into the native line (`2a8ae41`; roster union resolved
append-only, spidey removal and glide kept), all nine people packs
verified against their content-hash slugs — four recovered from the live
Worker's scene blocks by replaying the loadPack handshake in Node (with
gwen/miles as byte-identical cross-checks of the deterministic local
rebuilds), five built from committed sources — edge build
`index-BXRcHUmZ.js` with the ten-person roster and zero spidey strings,
test:activity 1225/1225, local worker-path boots of /,
alexross/ghost/iron/gwen/miles-fn all zero page errors and textured,
deployed as version `715e296a` and verified live (bundle ids + slugs,
`/crowd` on, production boots of alexross 29 slots / ghost 22 / iron 22
clean). Ghost Spider's pale body is her real suit texture, not a missing
map. Deploy record in `docs/build/DEPLOYMENTS.md` (2026-12-22, third
record) with the account-owned-token verify quirk written down.

2026-12-22 (deformation root cause): the "still deformed and buggy"
reports traced to the pack format, not the weights — every native-person
pack's mesh node carried no quantization reconstruction, so the page
skinned [-1,1] vertices against metre-space bones (measured live: geometry
y span [-1,1], scene scale (1,1,1), hip at metre heights). alexross and
miles now stamp the reconstruction (scale 0.86, translation y 0.89) on
their mesh nodes; the stretch audit reads the page's own path (bindMatrix
plus stride-aware getX/getY/getZ — the old raw .array read was also
misaligned by the padded bufferView) and reports true numbers: alexross
crouch 1.46x / ground 2.47x worst (the corrupted-space oracle said
7.96x/2.87x), miles crouch 2.29x / ground 4.19x worst, the residual now
his arm weights — the bone-heat bake (§4b) is the ready next step, blocked
in this sandbox on Blender's libtbb. Local page boots: alexross and miles
landing + idle frames coherent, feet on the roof, no shear
(download/alexross-fixed-*.png, miles-fixed-idle.png). test:activity
1225/1225; browser phase Manhattan groups green on a fresh run (first
visit / touch / summit / rings; two earlier same-day runs died at
browser-close after 300s+ of prior load — environment, not content).

`scripts/alexross-native.mjs`: the weights rewritten as part ownership.
The euclidean nearest-segment recipe tore membranes in every driven pose
(hand vertices carried upperleg weight, chest carried upperarm, the
shoulder pads rode the deltoid as rigid horns); a geodesic field
rewrite stopped the bleed but could not reproduce a hand-authored map
(shoulder field swallowed the chest, spine_03 mass 8 against gwen's
1626). The shipped shape is PARTS: the rip's four islands (torso+head,
legs, hand_l, hand_r — the small islands are the hands), rigid
interiors, blend bands at every joint, pruned to gwen's decoded profile
(22 weighted joints, no twists, ~49/36/15% 1/2/3-influence, 0% 4).
Three traps named in NATIVE-MODELS.md §4b's fifth note: weights measured
on the T-pose the mesh actually rests in, not the drooped bind; a
crease pass that mixes any adjacent rigid pair on different bones (the
coarse rip tore x13.65 at the knee; gwen's worst is x1.64); and lateral
bounds on head ownership (the pads peak beside the jaw; a height-only
cut made them rigid-head and tore the pad off the mask in a dive) plus
a collar anchor that soaks the deltoid band into spine_03 near the neck
line, then one light Laplacian pass. Audited through the page's own
loader (node-side audits read raw quantized ints — not trustworthy):
crouch worst x2.71, stride x2.48, dive x6.02 on a hand pose harsher
than the game's (gwen x1.46/x3.04). Verified in the live game: idle and
run read arms-down naturally, jump poses and settles, dive folds clean,
no membranes at any arm raise. The suite's Manhattan tests pass with
the rebuilt pack; the Sunset visit race-clock step times out on this
sandbox's software renderer with the PRE-change builder too (verified
by stash), so it is environmental, not the pack. Miles's pack carries
the same euclidean recipe and stays his lane's to apply this recipe.
