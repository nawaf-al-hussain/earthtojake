# Fresh sessions — mechanical enforcement

Every conflict class this repo has suffered traces to one root cause: **an
agent acting on stale context** — a clone left over from an earlier session,
an unpushed branch, a dirty worktree, a branch someone else already claimed.
Two recorded incidents:

- **2026-12-22 stale-agent rewind** — an old session reset its sandbox clone
  to a days-old tip by replaying its own commits
  (`docs/build/DEPLOYMENTS.md`, "sandbox restored after an old agent rewound
  it"). It was harmless only because every replayed commit happened to land
  byte-identical. That was luck, not a guardrail.
- **2026-12-22 production clobber race** — a deploy built from a tree whose
  `out/people` held six packs dropped the native cast from production.

Discouragement failed; mechanics work. Two commands make stale context
unworkable:

## The commands

```bash
# Start of session: brand-new clone, then preflight runs inside it (preferred)
npm run agent:fresh-session -- --branch <your-branch> --agent <domain>

# Or, in a clone that already exists: verify it is fresh before working
npm run agent:preflight -- --agent <domain> [--branch <name>]
```

`agent:fresh-session` refuses to reuse a directory (each session gets
`etj-fresh-<branch>-<timestamp>`), clones from origin, writes the AGENTS.md
commit identity repo-locally, and runs preflight in the fresh clone. Run it
from your workspace root, not inside another clone, and keep the clone on
persistent storage (container `/tmp` does not survive).

## What preflight hard-fails on

| Exit | Check | Failure means |
| --- | --- | --- |
| 1 | freshness matrix | HEAD behind origin (stale clone), ahead with unshared commits, or **diverged** (the rewind pattern) |
| 1 | clean worktree | tracked files modified/staged from a previous session |
| 2 | registry status | branch is merged / superseded / dormant / frozen in `docs/agents/REGISTRY.md` |
| 2 | registry ownership | branch owned by a different agent (scope conflict → PARALLEL-WORK.md) |
| 3 | commit identity | `git config` no longer matches the AGENTS.md identity |
| 3 | origin reachability | `git fetch` failed — preflight never guesses freshness |
| 3 | `agent:context` | the onboarding report itself is broken |

Passing prints `PREFLIGHT PASSED — fresh context confirmed` and writes a
forensics stamp to `.git/etj-session.json` (inside `.git`, never committed).
Every override (`--offline`, `--allow-dirty`, `--new`, `--skip-context`) is
recorded in that stamp, so a reviewer can see when a guardrail was bypassed.

## When to run it

1. **Session start** — `agent:fresh-session` (preferred) or `agent:preflight`.
2. **After every `git fetch` / pull / merge** that touches your line — the
   origin tip moved, so your freshness verdict expired.
3. **Before pushing** — cheap double-check that you are not pushing on top
   of a moved origin tip.

After a merge lands on `main`, every agent with an active line rebases onto
the new tip and re-runs preflight before the next commit.

## Rules of engagement

- A failed preflight is a **stop**, not a warning. Fix the state it names
  (pull, push, stash, fresh session) — never bypass it with overrides
  except with the owner's explicit instruction.
- Claim or release branches by updating the registry — both the ledger
  entry (append-only) and the machine block:
  `docs/agents/REGISTRY.md` → fenced ```registry block (schema
  `etj.registry/1`). Preflight reads that block: an owner mismatch exits 2.
- `--allow-dirty` exists for genuinely interrupted work (a crash mid-task).
  It is logged; using it routinely defeats the guardrail.

## Adoption on the other active lines

This kit lands on `foundation/agent-onboarding` (the default onboarding
branch). To enforce it on `mp-port` and `task/native-variants` before their
next sync, cherry-pick onto each:

- `scripts/agent-preflight.mjs` (new)
- `scripts/agent-fresh-session.mjs` (new)
- `package.json` (two script entries)
- `docs/agents/REGISTRY.md` (the machine block)
- `docs/agents/FRESH-SESSION.md` (new)
- `AGENTS.md` (preflight step + working rule + committing note)

On branches whose `REGISTRY.md` has no ```registry block yet, preflight
still enforces freshness, cleanliness and identity, and only warns about
ownership — so cherry-picking early is strictly better than waiting.
