# Feature adoption registry

Every deliberate divergence from upstream or from legacy `main` is recorded
here so future agents do not undo intentional decisions. Statuses:
**Adopted**, **Modified**, **Deferred**, **Rejected**, **Not evaluated**.

This file also counts as the single source for `npm run agent:context`
(it parses the Status column of the table below). Keep one row per feature;
add new rows at the bottom; never delete a decision — supersede it.

## Upstream commits since baseline `61a97dc`

| Upstream | Subsystem | Status | Decision & notes |
| --- | --- | --- | --- |
| `565c349` #113 — give back scenery arrays as they reach the card | island/world memory | Adopted | Sync #1 (2026-12-18): full diff reviewed; all 31 files untouched by the fork since `61a97dc` (per-file `git diff 61a97dc HEAD` empty); patch applied clean (plain + 3-way check) → commit `46c8521`. Zero multiplayer overlap. Tests ride along (island-cell, island-landmarks-last, free); suite 1050/1050 after adoption. |
| `92305da` #114 — island car records made as needed, not all at start | island traffic/fleet | Adopted | Sync #1 (2026-12-18): full diff reviewed; all 9 files untouched by the fork; incremental patch (`565c349→92305da`, applied after #113 — the naive `61a97dc→92305da` diff is cumulative) applied clean → commit `105fe33`. API rename `ctx.streamed.add`→`ctx.streamed.lend(keys, at)` is self-contained; no crowd references. Tests ride along (fleet, fleet-kerbside, island-traffic, island-kerb-bodies); suite 1050/1050. |
| `93bb98a6` #131 — draw the squares by reach on an iPhone or iPad | island/perf runs | Adopted | Sync #2 (2026-12-26): `splitMode` stops being a half-random comparison arm (`{mode,drawn}` + `report.split`) and returns the mode outright, asked apple/touch instead of a random; `runs.js` forward-applied from wave tip; `test/race.mjs`/`race.test.mjs` wave hunks (date-anchor) already ours — kept ours. |
| `2383d453` #132 — read flat fields at a face's first corner; start every page's builders with the page | render/open, island/perf early | Adopted | Sync #2: `open.js` + `early.js` + `test/island-flat.test.mjs` (new) from wave tip; `earlyMode(param, proof)` loses the `androidPhone` arm — `src/main.js` hunk hand-merged. |
| `cc46fd82` #134 — give a device one budget; the city what the card has free | budget/quality/graphics/vitals/sound | Adopted | Sync #2: the wave's core — `budget.js` re-applied (class table → lightTier/memoryOf one budget), `quality.js` governor drops `still`, `graphics.js` gains `.coarse` and drops `capPhoneHigh`, `vitals.js` budget counting re-banded, `sound.js`/`sound-ahead` wait for the budget; `src/main.js` budget block hand-merged (armOf/TRIAL/screen arms dropped with the model they served). |
| `b8165f6a` #135 — count the corner a card reads a flat field at | vitals | Adopted | Sync #2: flat-field corner counting rides the vitals re-band; `worker/vitals.js` band regexes updated with the wave. |
| `9ba869a1` #136 — tell a far wall once | render record | Adopted | Sync #2: `src/render/record.js` (new) + `test/render-record.test.mjs` (new) + `wash.vert`/`trickle.js`/`island/worker.js`/`island/index.js`/`render/index.js` record-once wiring from wave tip. |
| `84121221` #137 — count an iPhone or iPad on 2.2 GB; tell of a program the card will not link | budget/vitals | Adopted | Sync #2: `budget.js`/`vitals.js` from wave tip; `unlinked` export lands, `src/main.js` `onShaderError` hook hand-merged onto our bootstrap. |
| `b3f8ac5c` #138 — one vertex layout; a phone's High to the light tier's pixels | render/world/island | Adopted | Sync #2: `pad.js` folds into the one layout (makeStage loses `pads`), `capPhoneHigh` dropped from `graphics()`, world/island wave files from tip; `src/main.js` + `test/graphics.test.mjs` carried. |
| `c8cd880e` #139 — count a device on the memory it tells; which release a page was | budget/vitals/alive/vite | Adopted | Sync #2: `deviceMemory`-led counting + `alive.js` release note; `vite.config.js` gains `release()` + `__RELEASE__` beside our `__TEST__` define (hand-merged); history/race fixture date hunks already ours. |
| `25b4acfd` #140 — give back a batch geometry's arrays the moment they are replaced or sent | render/world | Adopted (half already in) | Sync #2: 6 of its 12 files were already wave-tip on main (union landing); the rest (`island/index.js`, `perf/chunks.js`, `trickle.js`, `release.js`, island + free/pad tests) forward-applied from tip. |
| `cbf99038` #141 — keep a batch geometry's arrays for the collector again | render/world | Adopted | Sync #2: the collector-keep correction over #140, same file set, forward-applied. |
| `e3b7db61` #143 — half-size sheets for a device short of memory, in every city | render/budget, sound, main | Adopted | Sync #2: `render/budget.js` sheet-cut + `sheets.atMost` for every city (not island-only); `src/main.js` + `test/budget.test.mjs` + `test/device-budget.test.mjs` carried. |
| `4710588f` #144 — Times Square's screens and haze, the trains' windows and lights, on phones whose compilers refused them | island/landmarks, world/rail | Adopted | Sync #2: `times-content.js` (KEEP loop off the shader), `rail/light.js`, `rail/glazing.js` + `rail/slots.js` (new, `eachTrain`) from tip; `times.js`/`overlay.js`/`train.js` callers untouched and compatible (signatures unchanged). |
| `07bde512` #145 — open the Multiplayer page for an invite in single player again | game/input, main | Deferred | Sync #2: not part of the phone-stability wave; our Multiplayer page is our own multiplayer experience (crowd/panel) — evaluate separately if the owner wants the invite path. |
| `3760bcda` #147 — tell players once of Jelly Games (JELLY=on builds) | jelly/* (new), input | Deferred | Sync #2: upstream branding, not EarthToJake's identity; the `src/jelly/*` panel and its test stay upstream-only. |

## Legacy `main` capabilities (detail: docs/migration/LEGACY-FEATURE-PARITY.md)

| Feature | Status | Decision & notes |
| --- | --- | --- |
| WS relay transport (DO push) | Adopted (differently) | Foundation rooms push a FRAME every tick (20/s) from `CrowdRoom`; legacy relay coalesces ~33/s. Room logic shared with DO in foundation — kept. |
| HTTP ping-pong fallback transport | Deferred | Revisited 2026-12-18: legacy's Vercel+Neon constraint is real and verified (`wt-main/prototype/vercel.json`, `api/mp.js`, separate relay) but does not exist here — `/crowd` upgrades straight into a Durable Object. The generic WS-blocked-network scenario stays unproven (no socket-failure telemetry yet), so no longer Rejected: **Deferred**. The pure `room.js` would accept a second transport cleanly; cost is a duplicated wire path and doubled DO traffic. Revisit on field evidence of WS-blocked users (surface socket failures via vitals). Detail: LEGACY-FEATURE-PARITY.md §2. |
| Snapshot cadence / latency tuning | Adopted (differently) | 20 Hz both ways; per-player adaptive delay 130–1400 ms with measured need and eased drain beats legacy's global 1.6×interval buffer. |
| Jitter-aware interpolation | Adopted (differently) | `trace.js`/`index.js` `behind`/`ease` per slot vs legacy `RENDER_FACTOR`/`JITTER_K`. Kept; do not port legacy constants. |
| Swing-aware extrapolation (rope-sphere rotation) | Deferred | Foundation extrapolates swings linearly up to `FLY=1.2 s`; anchor stability is handled by line serials so ropes never detach, but ghosts can drift off the arc. Port candidate (backlog #3 in MIGRATION-PLAN). |
| Rope anchor & tension interpolation | Adopted (differently) | Foundation holds anchors constant per line (no pop by construction) and lerps tension/clearance; legacy lerped the anchor across brackets. Kept. |
| Remote-player web rendering | Adopted (differently) | Full characters (player's own solvers) near + instanced recorded-pose figures far, ropes via `strands.js` — stronger and budget-aware vs legacy's bundle-hook actors. |
| Rope fallback rendering | Rejected | Re-validated 2026-12-18: the guarded failure mode is genuinely a bundle-patch problem (an injected ink hook could go missing/throw — `wt-main/scripts/patch_bundle_*.py`), absent in a source build; the equivalent protection here is content-level (`budget.js` sheds cost before frames suffer). WebGL context loss takes every renderer down alike; a throwing `strands.js` is a bug to fix. Re-open only on field telemetry of strand-surface errors. Detail: LEGACY-FEATURE-PARITY.md §8. |
| Fixed-step remote animation | Adopted (differently) | Legacy fixed a 120 Hz pose-speed bug in the bundled engine. Foundation animates characters procedurally with size-paced solving and blends figure frames on the GPU — the bug class is absent. |
| Friend locator (through-wall chips + edge chevron) | Adopted (differently) | Implemented 2026-12-18 (backlog #2, smallest useful version): roster rows tappable, the picked player rides apart in green with name + live distance, off-screen chevron clamp; drop on leave, no resurrection on reconnect (fresh ids), metres go quiet to '…' past the crowd's SILENT clock, hidden when a position is unfilled. Client-side only — wire, room, worker untouched, zero added traffic. `src/crowd/locator.js` (pure) + `overlays.js`; tests `test/crowd-locator.test.mjs`; plan `docs/plans/FRIEND-LOCATOR.md`. Browser smoke still owed on an asset machine. |
| Spectator mode when room full | Deferred | Foundation refuses a full room (1013) and seeks another room / returns to the old one; with `CAP=60` full rooms are rare. Revisit if join failures are observed. |
| Room capacity & lifecycle | Adopted (differently) | 60/room, multi-room cities, burst/refill rate limits, name verification, OFF close code, `/crowd/rooms` counts vs legacy 12-player single room. Kept. |
| Shared room clock (synchronized ambient city) | Deferred | Not in foundation: traffic/pedestrian/sky time still starts per page boot. Needs a design that fits the source architecture (room epoch in WELCOME/FRAME + a single sim-time feed). Backlog #4; touches rendering timing contracts. |
| Ghost overlap avoidance (solid ghosts) | Deferred | Deliberately absent: crowd "does nothing to the game" (`src/crowd/index.js` line 1) — pushing the local player would couple the crowd into the sim. Product decision required. |
| Diagnostics & perf probes | Partially adopted | Foundation has `scripts/mp_wire_test.mjs`, `mp_chip_diag.mjs`, `mp_grafts_e2e.mjs`, `bench.mjs`, `replay.mjs`. Legacy's fleet stays on `main` untouched; port a probe when a task needs it. |
| Deployment & cache-busting | Adopted (differently) | Vite-hashed assets + `worker/files.js` cache table + `_headers` + revalidated index vs legacy's version-stamped fixed bundle names. Kept. |

## EarthToJake-specific (non-upstream)

| Area | Status | Notes |
| --- | --- | --- |
| `AGENTS.md`, `docs/`, `agent:context` | Adopted | Engineering foundation, this session. Independent of upstream; keep PRs to upstream free of it. |
| Default-branch transition to source foundation | Deferred | Phase 6 — only after Phases 3–5 validate the foundation (MIGRATION-PLAN). Owner decision, never automatic. |
