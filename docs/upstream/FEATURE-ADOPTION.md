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
