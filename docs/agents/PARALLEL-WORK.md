# Parallel work — isolation, ownership, shared areas

## Worktrees, not shared checkouts

Every concurrent agent gets its own branch **and its own worktree** so the
file system never races:

```sh
git -C <main clone> worktree add ../wt-<task> -b task/<topic> foundation/agent-onboarding
cd ../wt-<task> && npm ci   # node_modules are per-worktree
```

- Branch naming: `task/<topic>` for scoped tasks, `upstream/<topic>` for
  upstream evaluations, `exp/<topic>` for experiments. Long-lived topic
  branches (`mp-port`, `anim/quick-wins`) exist from before — do not reuse
  them.
- One branch per task; one agent per branch per worktree.
- Merge order is the integration owner's (see `WORKFLOW.md`); agents never
  merge each other's branches into the integration branch directly.

## Subsystem ownership map

| Subsystem | Path | Owning concerns |
| --- | --- | --- |
| Gameplay & movement | `src/game/` (minus `multiplayer.js`, `courses/net.js`) | Movement feel, motor contracts |
| Multiplayer client | `src/crowd/`, `src/game/multiplayer.js`, `src/game/courses/net.js` | Wire, rooms, interpolation, crowd UI |
| Multiplayer backend | `worker/crowd.js`, `worker/live.js`, `tools/crowd/`, `wrangler.jsonc` | Rooms, capacity, kill switch |
| Worker (non-crowd) | `worker/` telemetry, race, community, files, `*.sql` | Leaderboard, telemetry, assets |
| Rendering & performance | `src/render/`, `src/island/perf/`, `src/crowd/budget.js` | Context loss, budgets, LODs |
| Upstream sync | `docs/upstream/*`, `baseline.json` | Registry, sync log |
| World/data | `src/world/`, `src/island/`, `data/island/`, `tools/island/` | Districts, tile data regeneration |

Cross-subsystem tasks pick the owner of the *primary* subsystem and list
the second in the scope contract.

## High-coordination areas (contract files)

Changes here need advance notice + owner approval
(`WORKFLOW.md`, level 3):

- `src/crowd/wire.js` — byte format; version bump or additive fields only.
- `src/crowd/room.js` — runs verbatim in DO and local server.
- `src/game/motor.js` — `trace.js` reads its gravity; movement changes
  alter remote rendering.
- `src/game/play.js` — loop timing contracts.
- `worker/index.js` + `worker/*.sql` — API and schema; deployed data.
- `src/render/index.js` — context lifecycle all rendering hangs on.
- `docs/upstream/FEATURE-ADOPTION.md` — append rows; never rewrite
  decisions.

## Conflict avoidance rules

- Never edit a file outside your scope contract, even to "fix" something.
  Report it to the owner instead.
- Two agents needing the same file is a scope-contract bug: stop and
  renegotiate through the integration owner.
- Generated outputs (`out/`, `data/island/*.bin`, `share/`) are produced by
  tools, never hand-edited; if your task regenerates them, say so in the
  contract.
- Keep `docs/STATUS.md` updates to your own task's lines (Blockers/Next
  tasks) to avoid doc contention; the integration owner reconciles.
