# ADR-002 — One mainline: `main` is the only branch

- **Status:** Accepted
- **Date:** 2026-12-25
- **Deciders:** Project owner; primary engineering agent
- **Authorization:** The owner's 2026-12-25 message ("Should we have one or
  two branches only… now is the perfect time, other agents have stopped
  working… Come up with a perfect solution") authorizes the branch
  consolidation, including the deletions AGENTS.md reserves to owner
  authorization.

## Context

Roughly twenty deploy incidents in December 2025 (the deploy records in
`docs/build/DEPLOYMENTS.md` name them one by one) traced to five
mechanisms, all rooted in the multi-branch, multi-agent layout:

1. **Parallel lines carrying overlapping code.** The wall run's drawing
   was fixed on the mp-port line (`7164432`, 2026-12-24) while deploys
   shipped from the union line, which still drew the travel-paced stride —
   so the owner saw the fix, lost it after the fourteenth record's
   rollback, and saw it again only after a cherry-pick (`8253801`) onto
   the deployed line. The TASM2 "Spider-Man" menu entry was dropped by a
   roster redesign on one line and stayed missing on the line that
   deployed. Same fix, two lines, never in both.
2. **Stale branch pointers that lied.** On 2026-12-25 the local `main`
   and `mp-port` both still pointed at `b6c42ce` (an early-union record
   commit), while the real line had 38 commits more on
   `task/live-restore`. Any agent or build starting from "main" or
   "mp-port" got a tree missing every recent fix — the owner's "I honestly
   think some of the things you have worked on are gone."
3. **Onboarding docs pointed away from the deployed line.** AGENTS.md
   item 4 told every agent the default working branch was
   `foundation/agent-onboarding` (4 commits off the deployed line) and to
   "confirm you are on the branch your task assigned you" — so concurrent
   agents legally started from different, mostly stale, tips.
4. **Rollback arithmetic dropping fixes.** The fourteenth record's
   rollback restored an older worker version and silently removed two
   fixes the owner had already been given; neither was a new bug, both
   looked like regressions.
5. **Stale build inputs.** Deploys were built from `out/` inputs that did
   not match the roster line (the stale-pack deploys; a roster 106 when
   107 was live), producing missing models in an otherwise correct build.
6. **Sandbox rewinds losing unpushed work** (the tenth record) — with no
   single pushed mainline, recovered commits had to be rebuilt from the
   session record.

## Decision

One mainline. **`main` is the only branch** (local and on `origin`); the
`upstream` remote stays as a read-only mirror of the original project.

- `main` holds the deployed game, or sits ahead of it only by commits the
  full suite passed on and the deploy records describe. The deployed
  final version is tagged `release/final-2026-12-25` (worker `b60e9127`,
  bundle `index-BQtJgUfb.js`).
- **Every other branch was deleted after its tip was tagged.** Nothing is
  lost: a tag is a branch that never moves, and `git branch <name> <tag>`
  restores any line with the owner's say-so.
- **Task branches are short-lived:** `task/<topic>`, cut from `main`'s
  fetched tip, merged back (or deleted) before the session ends. Work
  that must not ship yet is parked on an `archive/<name>-<date>` tag,
  never a long-lived branch.
- **Deploys only from `main`'s tip** after the full preflight (packs
  byte-verified against the roster line via
  `scripts/restore-spider.mjs --force`, out/edge rebuilt from the tip,
  full suite, `preflight_boot.mjs` boots, `menu_drive.mjs` roster), then
  the worker version + bundle hash recorded in
  `docs/build/DEPLOYMENTS.md` and the deploy tagged.
- **A rollback re-lands what it loses:** after any rollback, the dropped
  fixes return to `main` before the next owner report.
- The onboarding docs were rewritten to match (AGENTS.md "One mainline",
  `docs/START-HERE.md`, `docs/agents/WORKFLOW.md`,
  `docs/agents/PARALLEL-WORK.md`).

## Branch inventory at the consolidation (all tips verified before deletion)

| Branch | Tip | Unique vs `main` | Disposition |
| --- | --- | --- | --- |
| `mp-port` (origin) | `b9b4b5b` | 12 | `archive/mp-port-2026-12-25` — perch handoff (`d41ca4f`, `a28ac70`), catch envelopes (`59b6d92`, `4fcfe5a`), trick gate's maintain manner (`eb7b309`), wall formulas (`7164432`, already cherry-picked as `8253801`), its own records |
| `mp-port` (local) | `b6c42ce` | 0 (stale pointer, already in main's history) | deleted |
| `mp-port-old` | `a0da9a6` | 2 | `archive/mp-port-old-2026-12-25` |
| `record/rollback-union` | `55c0710` | 0 (ancestor) | deleted |
| `task/live-restore` | `8fe9e90` | became `main` (fast-forward) | deleted |
| `anim/quick-wins` | `65ffb02` | 1 | `archive/anim-quick-wins-2026-12-25` |
| `anim/quick-wins-rebased` | `17377ca` | 0 | deleted |
| `best` | `e899ba4` | 2 | `archive/best-2026-12-25` |
| `feature/character-animation-system` | `e948210` | 0 | deleted |
| `foundation/agent-onboarding` | `ca83333` | 4 | `archive/foundation-agent-onboarding-2026-12-25` — the fresh-session enforcement scripts (`agent:preflight`, `agent:fresh-session`) are NOT on `main`; porting them is a normal task under the new policy |
| `foundation/fresh-session-preflight` | `a257b8c` | 2 | `archive/foundation-fresh-session-preflight-2026-12-25` |
| `task/native-variants` | `afae583` | 0 | deleted |
| `task/spidey-engine` | `5c0570b` | 0 | deleted |
| `task/spidey-mode` | `dbdff7f` | 0 | deleted |
| `task/union-reconcile` | `1ee491a` | 3 | `archive/task-union-reconcile-2026-12-25` |

**Work parked, not lost** (on `archive/mp-port-2026-12-25`, the former
records' "next union" list): the perch handoff pair, the catch envelopes
pair, the trick gate's maintain manner. Each returns as an ordinary
`task/<topic>` branch on `main` if the owner wants it live — riding the
normal preflight-and-deploy cycle, never a second line.

## Rationale

Every mechanism above is impossible or immediately visible under one
mainline: there is no second line for a fix to miss; a stale checkout is
caught by the fetch-and-ff-only ritual every session starts with; a
rollback's losses are named against the tag of the deployed version and
re-landed; build inputs are verified before the build, not after the
owner reports. The cost — no long-running experiments on the side — is
deliberate: experiments live on tags until they are ready to become
ordinary tasks.

## Consequences

- Agents start every session with `git fetch origin && git checkout main
  && git merge --ff-only origin/main` (AGENTS.md item 4).
- Concurrent agents still isolate via worktrees
  (`docs/agents/PARALLEL-WORK.md`), but every worktree branches from the
  same tip and lands within its session.
- The GitHub default branch is `main` (unchanged); deleted remote
  branches disappear from PR views, but their commits stay reachable via
  the pushed tags.
- The next deploy tags the worker version; the deploy record names tag,
  worker version and bundle hash together.
