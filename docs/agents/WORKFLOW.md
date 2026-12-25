# Agent workflow — scope contracts and integration

Multiple coding agents work on EarthToJake concurrently. This document
defines how a task starts, runs and lands. See `PARALLEL-WORK.md` for
worktree mechanics and ownership, `TESTING.md` for what to run and record.

## Every task starts with a scope contract

Before writing code, the agent (or the owner/integration lead assigning it)
fills in:

```markdown
## Task: <one-line objective>          (Task ID: <global order, e.g. 2-a>)
- Objective: <what changes for the user or the codebase>
- Working branch: <branch>, worktree at <path>
- Allowed files/dirs: <explicit list — everything else is off-limits>
- Must NOT touch: <shared files, e.g. src/crowd/wire.js>
- Interfaces it may modify: <none, or named contracts with notice>
- Dependencies: <other tasks, branches, upstream commits>
- Required tests: <commands from docs/agents/TESTING.md>
- Deliverables: <code, tests, docs updates, registry rows>
- Coordination: <who must be notified, which contracts are touched>
```

If you cannot state the allowed files, you are not ready to start.

## Coordination levels

1. **Independent** (default): separate subsystem, separate branch, no
   shared files. Proceed.
2. **Contract-adjacent**: reads shared contracts, does not change them.
   Proceed; re-check the contract files before your final merge.
3. **Contract-changing**: modifies wire format, room logic, player-state
   representation, movement interfaces, Worker API/schema, game-loop
   timing, or rendering lifecycle. Requires: (a) a written note in the task
   brief and in `docs/STATUS.md` *before* implementation, (b) explicit
   owner approval, (c) a migration/compat story for anything already
   deployed (e.g. wire versioning), (d) notification of the agents owning
   dependent subsystems.

Shared contract files (do not edit silently):
`src/crowd/wire.js`, `src/crowd/room.js`, `src/game/motor.js`,
`src/game/play.js`, `worker/index.js`, `worker/*.sql`, `wrangler.jsonc`,
`src/render/index.js`.

## Integration

A task's own session lands its work into the shared mainline (`main`) —
from `main`'s latest tip, after the covering tests and the full suite are
green:

1. Re-run `npm run agent:preflight -- --agent <domain> --pre-land` — it
   hard-fails if `origin/main` moved under your branch (rebase first),
   your branch is unpushed, you have no registry session entry, or
   another live session now claims overlapping files.
2. Read the task's report: files, commits, tests run, limitations.
3. Inspect the diff — look for conflicting assumptions (constants changed
   on both sides, imports reoriented, duplicated helpers).
4. Run the covering tests, plus `npm run test:activity` as the gate.
5. Verify behavior claims — a report of "works" without a recorded test
   run is not verification.
6. Merge or apply forward; update `docs/upstream/FEATURE-ADOPTION.md`,
   `docs/STATUS.md` and, for multiplayer behavior, `docs/ARCHITECTURE.md`.
7. Push. Never force-push. Check out of `docs/agents/REGISTRY.md`
   (remove your `sessions[]` entry, append your close-out ledger line).

If the landing deploys: `npm run deploy` chains `deploy:check`, and the
registry's `lastDeploy` block + `docs/build/DEPLOYMENTS.md` get the new
bundle, worker version and tag (REGISTRY.md rule 6).

## Session discipline

- Start: `agent:fresh-session` (preferred) or `agent:preflight -- --agent
  <domain>` → registry check-in (scope claim) → read `docs/STATUS.md`.
- During: after every fetch/merge/rebase re-run preflight; if the
  mainline moved, rebase and re-run covering tests.
- End: tests recorded → docs updated → small reviewable commits → push →
  `--pre-land` clean → land on `main` → registry check-out →
  leave `agent:context` accurate → report per `AGENTS.md` (what changed,
  what was verified, what was not).
- If a task cannot finish in one session: commit the completed portion,
  push the task branch, note the remaining steps in `docs/STATUS.md` and
  keep your registry claim (it expires after 24 h — a takeover then
  happens by append, never by silent edits).
