# Fresh sessions — mechanical enforcement

Every conflict class this repo has suffered traces to one root cause: **an
agent acting on stale context** — a clone left over from an earlier
session, an unpushed branch, a dirty worktree, a branch someone else
claimed, a second line that dropped a fix the first line carried. The
recorded incidents:

- **2026-12-22 stale-agent rewind** — an old session reset its sandbox
  clone to a days-old tip by replaying its own commits. Harmless only
  because every replayed commit landed byte-identical. Luck, not a
  guardrail.
- **2026-12-22 production clobber race** — a deploy built from a tree
  whose `out/people` held six packs dropped the native cast from
  production.
- **2026-12-24/25 wall run + TASM2 regressions** — fixes landed on one
  branch while deploys shipped from another line that never carried them;
  the owner saw the same fix break twice.
- **2026-12-25 sandbox rewind (live)** — hours after the owner called the
  one-mainline consolidation, the sandbox clone rolled itself back to a
  days-old tip (stale branch pointers, tags gone). Rebuilt from origin in
  one command because the mainline is always pushed. This is the normal
  failure mode of a recycled sandbox — plan for it.

Discouragement failed; mechanics work. Two commands make stale context
unworkable:

## The commands

```bash
# Start of session (preferred): brand-new clone of the mainline, preflight runs inside it
npm run agent:fresh-session -- --agent <domain>

# Or, in a clone that already exists: verify it is fresh before working
npm run agent:preflight -- --agent <domain>
```

`agent:fresh-session` refuses to reuse a directory (each session gets
`etj-fresh-main-<timestamp>`), clones **`main`** — the one mainline,
ADR-002 — from origin, writes the AGENTS.md commit identity repo-locally,
and runs preflight in the fresh clone. Task branches are cut INSIDE the
fresh clone from `main`'s tip when the work needs isolation. Run it from
your workspace root, not inside another clone, and keep the clone on
persistent storage (container `/tmp` does not survive).

## What preflight hard-fails on

| Exit | Check | Failure means |
| --- | --- | --- |
| 1 | freshness matrix | `main` behind/diverged from origin (stale clone, the rewind pattern), unshared local commits, a dirty worktree, a branch name outside the policy, or (with `--pre-land`) a task branch that stopped following the mainline or has unpushed commits |
| 2 | registry scope conflict | another LIVE session in `docs/agents/REGISTRY.md` claims overlapping files — wait, split, or take over an expired (> 24 h) claim by append |
| 2 | landing hygiene (`--pre-land`) | no registry session entry, or the branch is not registered/pushed |
| 3 | commit identity | `git config` no longer matches the AGENTS.md identity |
| 3 | origin reachability | `git fetch` failed — preflight never guesses freshness |
| 3 | `agent:context` | the onboarding report itself is broken |

Passing prints `PREFLIGHT PASSED — fresh context confirmed` and writes a
forensics stamp to `.git/etj-session.json` (inside `.git`, never
committed). Every override (`--offline`, `--allow-dirty`, `--new`,
`--skip-context`) is recorded in that stamp, so a reviewer can see when a
guardrail was bypassed.

## When to run it

1. **Session start** — `agent:fresh-session` (preferred) or
   `agent:preflight` in the existing clone.
2. **After every `git fetch` / merge / rebase** — the mainline tip moved,
   so your freshness verdict expired.
3. **Before landing** — `agent:preflight -- --pre-land`: hard-fails unless
   your branch follows the latest `origin/main`, is pushed, and your
   registry session is registered and scope-clear.
4. **Before deploying** — `npm run deploy` chains `npm run deploy:check`,
   which verifies the live Worker still serves the bundle recorded in the
   registry's `lastDeploy` block. If production changed outside the
   recorded process, the check hard-fails: investigate, re-land what that
   change lost, record it — never clobber unknown production state.

## Rules of engagement

- A failed preflight is a **stop**, not a warning. Fix the state it names
  (fetch + ff-only, push, stash, fresh session) — never bypass it with
  overrides except with the owner's explicit instruction.
- Claim or release file scope by updating `docs/agents/REGISTRY.md` — the
  ledger line (append-only) AND the machine block (`etj.registry/2`).
  Preflight reads the machine block: an overlapping live claim exits 2.
- `--allow-dirty` exists for genuinely interrupted work (a crash
  mid-task). It is logged; using it routinely defeats the guardrail.
- After another session lands on `main`, rebase your task branch onto the
  new tip, re-run covering tests, and re-run preflight before your next
  commit.
