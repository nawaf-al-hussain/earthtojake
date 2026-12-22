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

## Deployments: the shared Worker is live state

`npm run deploy` (edge build, then `wrangler deploy`) publishes to
swing.ghostcity-mp.workers.dev — the one shared, live deployment every
agent and the owner verify against. Two properties make it dangerous:

- It is **last-writer-wins**: whatever tree you deploy from replaces the
  live game, merged or not. The next deploy from `main` silently "undoes"
  a WIP deploy — and a WIP deploy silently replaces audited code.
- It is **not version-controlled**: rolling back means redeploying an
  older tree from someone's machine.

Rules:

- Deploy to the shared Worker **only from `main`**, or from another ref
  with the owner's explicit approval logged in the agent registry
  (`docs/agents/REGISTRY.md`).
- **Log every deploy** in the registry at deploy time: branch, commit
  SHA, what changed, who.
- Verify WIP on your own machine — `npm run build && npm run preview`
  (local Worker) or a capture test — never by deploying a WIP branch to
  swing.
- `wrangler.jsonc` bindings, the D1 schema and `worker/*.sql` are
  deployment contracts (see AGENTS.md): a deploy that changes them needs
  advance notice in the registry.
- Rollback = redeploy `main` at the last logged-good commit; note it in
  the registry.
