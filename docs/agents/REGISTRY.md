# Agent registry — live coordination ledger

The static rules live in AGENTS.md, `docs/agents/WORKFLOW.md` and
`docs/agents/PARALLEL-WORK.md`; they say HOW to work. This file is the live
ledger: WHO is working on WHAT right now, in which worktree, claiming which
file scope, and WHAT production currently serves. It exists so parallel
agents never conflict and never undo each other — in git or on the live
Worker. Check in here before your first commit; it takes one minute and it
is the cheapest conflict insurance this repo has. The preflight reads the
machine block below and hard-fails a session whose claimed scope overlaps
another live session's.

## Rules

1. **Check in at session start** — before your first commit, append your
   entry to the Ledger (template below) AND fill a `sessions[]` entry in
   the machine block with the same facts. One agent, one branch, one
   worktree, one scope.
2. **Check out when done** — append a close-out line under your entry
   (merged / parked / abandoned + final head SHA) and REMOVE your
   `sessions[]` entry from the machine block. Never delete or rewrite an
   existing ledger line; corrections are new lines. If two appends land on
   the same lines, keep both — newest last.
3. **Scope claims are exclusive.** Two live sessions must not claim the
   same file or directory. `npm run agent:preflight` hard-fails (exit 2)
   on an overlap. To take over an expired claim (> 24 h without movement),
   append a takeover line and update the machine block — never silently.
4. **Keep the claim honest.** Claim the directories you will actually
   touch (directories over files where possible); widen only by a new
   registry line. A claim does not grant contract files — those still
   need owner approval per `WORKFLOW.md`.
5. **Follow the mainline.** Every task branch is cut from `main`'s fetched
   tip (ADR-002) and lands before the session ends. If `origin/main`
   moved under you, rebase onto it and re-run covering tests before
   landing — preflight `--pre-land` hard-fails a branch that stopped
   following the mainline.
6. **Deploys.** `npm run deploy` chains `deploy:check` first: it verifies
   the live Worker still serves exactly the bundle recorded in
   `lastDeploy` below — if production changed outside the recorded
   process, deploying would clobber it blind, so the check hard-fails.
   After a deploy: verify (the sixteenth record's checks), record it in
   `docs/build/DEPLOYMENTS.md` (the canonical deploy ledger — every
   deploy, worker version, bundle hash), update `lastDeploy` here (bundle
   name, full sha256, worker version, date), and tag. An unlogged deploy
   may be treated as unauthorized and re-landed over.
7. **Credentials never travel through chat, issues, commits, or logs.**
   A credential surfaced in the open is revoked and rotated at once.

## Check-in template (ledger, append-only)

```
Agent:  <domain: anim / crowd / mp / verify / <new>>
Branch: <task/<topic> @ short-sha>   (or main, for docs/policy sessions)
Scope:  <directories/files you will touch>
Tests:  <commands you will run>
Deploys planned: <yes/no — target>
ETA:    <one line>
```

## Machine block (read by `agent:preflight` and `deploy:check`)

Schema `etj.registry/2`. `sessions[]`: one entry per LIVE session —
agent, branch, worktree, claimed scope paths, ISO timestamp, one-line
task. Remove your entry at check-out; claims older than 24 h are expired
(preflight warns, and takeover is by append). `lastDeploy`: exactly what
production serves right now — bundle name, full sha256, worker version,
date, record pointer.

```registry
{
  "schema": "etj.registry/2",
  "mainline": "main",
  "sessions": [
    {"agent": "anim", "branch": "task/bind-normalize", "worktree": "scripts/animwork/push-repo",
     "scope": ["src/player/bind-normalize.mjs", "src/player/spider/index.js",
               "scripts/analyze-pose.mjs", "scripts/bind-sheets.py",
               "scripts/anim-capture.mjs", "scripts/anim-serve.mjs", "scripts/anim-sheets.py"],
     "since": "2026-12-26T04:20:00Z",
     "task": "bind normalization: re-aim imported packs' binds onto the tuned convention (pins-in-armpits / splayed-swing-legs fix), offline-posed validation + capture-rig proof",
     "note": "2026-12-26 ~05:10 close-out: fix landed as PR #6 (rebased c03ef5a, suite 1267/1267). In-game visual on the local capture build blocked by a separate local render defect (SU packs shred with or without the fix; production renders them fine) — ticketed in ANIMATION-REVIEW.md 3.5. Production deploy pending owner token."
  },
  "lastDeploy": {
    "when": "2026-12-26",
    "bundle": "index-BuGzUze9.js",
    "sha256": "276302f1cce308d3e98254cd9bb1702337b26708a960f3f0eeaceb4a5ece51cc",
    "worker": "0a59ecd4-de22-4ffa-9512-bd5fae0c5d41",
    "record": "docs/build/DEPLOYMENTS.md — seventeenth record"
  }
}
```

## Branch map (since the 2026-12-25 consolidation, ADR-002)

| Ref | What |
| --- | --- |
| `main` | **The only branch.** Holds the deployed game or sits ahead of it only by suite-green, recorded commits. Deploys happen only from its tip. |
| `task/<topic>`, `upstream/<topic>`, `exp/<topic>` | Short-lived session branches, cut from `main`'s tip, landed or deleted before the session ends. |
| `release/final-2026-12-25` | Tag: the deployed final version (worker `b60e9127`, bundle `index-BQtJgUfb.js`). |
| `archive/<name>-2026-12-25` | Tags holding every former branch tip (mp-port, foundation/*, best, anim/*, …). Nothing was thrown away; a line returns with `git branch <name> <tag>` and the owner's say-so. Work parked on `archive/mp-port-2026-12-25`: the perch handoff pair, the catch envelopes, the trick gate's maintain manner. |

The pre-consolidation registry (branch map of thirteen lines, deployment
ledger rows back to 2026-12-18) is preserved at
`archive/foundation-agent-onboarding-2026-12-25:docs/agents/REGISTRY.md`.

## Ledger — sessions and landings (append-only)

| When (UTC) | Agent | What happened |
| --- | --- | --- |
| 2026-12-25 ~09:50 | primary | Landed the one-mainline consolidation + this registry: `main` fast-forwarded to the deployed tip (`8fe9e90`), every other branch archived as tags and deleted, policy rewritten (ADR-002, AGENTS.md, START-HERE, WORKFLOW, PARALLEL-WORK); pushed as `239aaa6`. No deploy — production untouched, verified serving `index-BQtJgUfb.js`. |
| 2026-12-25 ~10:30 | primary | Landed the coordination upgrade (fresh-session kit ported from `archive/foundation-fresh-session-preflight-2026-12-25`, adapted to the one mainline; `deploy:check` added; `agent:context` updated). Sandbox rewind this day observed and rebuilt from origin in one command — the mainline-first discipline proved out. |
| 2026-12-25 ~19:00 | anim | Checked in on `task/anim-new-takes`: the owner asked the animation line to resume — procedural improvements and new animations. Plan: the `anim/quick-wins` (`65ffb02`) audit the parity doc's Unknowns section has been owed, then three new takes drawn by the solvers (an eighth swing family, a fifth crest shape, a second three-point landing), extended takes tests, bone probes. Scope as in the machine block. Deploys planned: yes, from `main`'s tip after the full preflight, pending the owner token. |
| 2026-12-26 ~02:00 | anim | Checked out — MERGED. `task/anim-new-takes` landed on `main` as `12e788a` (fast-forward, branch deleted after the push), the audit written into the parity doc, three new takes in the solvers, 1267/1267 and all three browser halves green. Deployed from `main`'s tip: worker `0a59ecd4`, bundle `index-BuGzUze9.js`, verified live (the seventeenth record); tagged `release/anim-takes-2026-12-26`. The scope held: performance/acrobat/hang, the two takes tests plus two new ones, the probe script, the parity doc, STATUS, this registry. |
| 2026-12-26 ~04:20 | anim | Checked in on `task/bind-normalize`: the owner's imported-model complaint (arms pinned out "as if with pins in the armpits", swing legs splayed, stiff hips on TASM2 + the 106 SU rips) root-caused offline — `movement()`'s absolute aims inherit each pack's own bind limb directions, and the rips ship 54-71° arm binds (Carla: 45°). Fix: `src/player/bind-normalize.mjs` re-aims the bind onto the tuned convention and rebuilds the skin's inverses; wired in `spider/index.js`; suite 1259/1259. No deploy. |
