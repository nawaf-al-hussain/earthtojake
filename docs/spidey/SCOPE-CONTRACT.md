# Task: SpiderFuser mode (Task ID: SPIDEY-1)

## Objective
A separate game mode (`?mode=spidey`, later a menu entry) across both city maps:
the player becomes the SpiderFuser character with his own movement engine —
web-swing (13 styles + endings), zip, glide, wall crawl — reproduced 1:1 from
the reverse-engineered data in `SpideyReverseEng` (private study repo of
`com.rusergames.spiderfuser` v2.05). The existing swingverse mode is untouched.

## Working branch / worktree
- Branch: `task/spidey-mode`
- Source of truth for extracted data: local clone of
  `nawaf-al-hussain/SpideyReverseEng` (public; assets © R-USER Games, private
  study only — nothing extracted ships to any public URL)

## Allowed files/dirs
- `docs/spidey/*` (this contract, plan, findings)
- `tools/spidey/*` (offline data pipeline: SpideyReverseEng → game data)
- `src/game/motion/spidey/*` (new subsystem, parallel to existing motion)
- `src/game/motion/spidey/data/*` (generated: params, styles, clip catalog)

## Must NOT touch
- `src/crowd/wire.js`, `src/crowd/room.js` (shared contracts; additive wire
  fields come later as a separate contract-changing task with owner approval)
- `src/game/motor.js`, `src/game/play.js`, `src/render/index.js`
- `worker/*`, `wrangler.jsonc`
- `data/island/*`, `out/`, `share/` (generated)
- Existing swingverse motion/animation code paths (`src/game/motion/*` outside
  `spidey/`, `src/player/*`) — read freely, change nothing

## Interfaces it may modify (later, with approval)
- Mode selection surface (start/menu) — **APPROVED by the owner 2026-12-19**
  ("apply the hook and go along with the best menu entry decision"): applied
  as the `src/main.js` boot hook + the pause card's Spider switch; the
  decision and its rationale are documented in `docs/spidey/MODE-ENTRY.md`.
  Files touched on the shared surface: `src/main.js`, `src/game/controls.js`,
  `src/game/input/menu.js`, `src/game/input/ink.js`,
  `src/game/input/controls.css`. No contract file was touched.
- Additive `wire.js` fields for SpiderFuser animation states (phase 5, level-3)

## Dependencies
- `SpideyReverseEng` clone (assets/, docs/, code/ghidra_project/decompiled/)
- Three.js 0.180 (already the game's engine)

## Required tests
- `npm run test:activity` stays green (the gate) — current baseline 1058
- New: unit tests for the ported swing math (parabola, pendulum timing, style
  picker) against values computed from the decompiled bodies
- Browser verification asset-blocked until a skinned SpiderFuser GLB exists

## Deliverables
1. This contract + `docs/spidey/PLAN.md`
2. `tools/spidey/extract_params.py` — verified data pipeline run (committed
   outputs under `src/game/motion/spidey/data/`)
3. Phased implementation per `PLAN.md`, one commit per reviewable step

## Coordination
- No other agent assigned to `src/game/motion/spidey/` or `tools/spidey/`
- Wire/multiplayer work: separate contract before phase 5
