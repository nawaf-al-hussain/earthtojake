# AGENTS.md — rules for every coding agent on EarthToJake

EarthToJake is an independently maintained downstream of
[swingverse](https://github.com/earthtojake/swingverse). It has its own
identity, roadmap and multiplayer experience. Upstream is a source of
improvements to evaluate, never an authority to copy wholesale.

## Before you touch any code

1. Read [`docs/START-HERE.md`](docs/START-HERE.md) first.
2. Read [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) for the subsystem you
   will touch, and [`docs/upstream/FEATURE-ADOPTION.md`](docs/upstream/FEATURE-ADOPTION.md)
   before implementing anything that upstream or an archived line may
   already have solved.
3. Run `npm run agent:preflight -- --agent <your-domain>` — it mechanically
   hard-fails a stale clone, a dirty worktree, a wrong branch name, an
   overlapping scope claim from another live session, or a misconfigured
   identity. It is a stop, not a warning
   ([`docs/agents/FRESH-SESSION.md`](docs/agents/FRESH-SESSION.md)).
4. **Check in to [`docs/agents/REGISTRY.md`](docs/agents/REGISTRY.md)** —
   append your ledger entry and fill a `sessions[]` entry in the machine
   block claiming your file scope. Preflight reads that block: two live
   sessions cannot claim the same files. Check out when done.
5. Inspect `git status` and `git log --oneline -1`. You work on `main` —
   the only branch — at its latest tip: `git fetch origin && git checkout
   main && git merge --ff-only origin/main` before starting (preflight
   enforces this), because a sandbox can rewind to a stale checkout — it
   happened again on 2026-12-25, hours after the consolidation. A
   `task/<topic>` branch exists only while one task runs — see "One
   mainline" below.
6. Read the code you are about to change, and its callers, before editing it.

## Working rules

- **Never assume upstream is better.** Evaluate every upstream or legacy
  change for compatibility, quality, performance and relevance. Record the
  decision in the adoption registry, including deliberate rejections.
- **Never blindly overwrite local implementations.** The source foundation
  often solves a problem differently and on purpose.
- **Stack on the tip, never fork sideways.** All work builds on `main`'s
  latest commit; no second line carries overlapping code — that is the
  failure mode behind the December 2025 regressions
  ([`docs/decisions/ADR-002-one-mainline.md`](docs/decisions/ADR-002-one-mainline.md)).
- **Do not edit generated or packed output** (`out/`, `data/island/*.bin`,
  `share/`) when source files exist. Regenerate with the tools instead.
- **Preserve contracts.** Player-state representation, the wire protocol
  (`src/crowd/wire.js`), actor lifecycle, movement interfaces, Worker API and
  D1 schema, game-loop timing and rendering lifecycle are shared contracts.
  See [`docs/agents/PARALLEL-WORK.md`](docs/agents/PARALLEL-WORK.md). Changing
  one requires documentation and advance notice to affected agents.
- **Work only within your claimed scope** (worktree + branch + registry
  claim). If your task needs a file another session claims, or a file
  outside your scope, coordinate first — preflight enforces the claim
  list mechanically.
- **Run the tests that cover your change** (see
  [`docs/agents/TESTING.md`](docs/agents/TESTING.md)). Never report a test as
  passing unless you ran it in that session. Historical commit messages are
  not test results.
- **Report exactly what you changed and what you verified** — files, commits,
  commands executed, pass/fail, known limitations. Include what you did *not*
  verify.
- **Never do destructive operations without explicit owner authorization:**
  no branch deletion, no force-push, no history rewrite, no resetting
  `main`, no changing the GitHub default branch, no editing production
  deployment settings (`wrangler.jsonc` bindings, secrets, domains) without
  validation.
- **Never commit secrets.** Tokens, keys, credentials and production
  identifiers stay out of source and history.

## One mainline (2026-12-25, ADR-002)

`main` is the project's only branch. It holds the deployed game, or sits
ahead of it only by commits the full suite passed on and the deploy
records describe. The 2026-12-25 consolidation deleted every other
branch after tagging each tip (`release/final-2026-12-25`,
`archive/*-2026-12-25`); nothing was thrown away — an archived line
comes back with `git branch <name> <tag>` and the owner's say-so.

- **One task branch at a time**, named `task/<topic>`, created from
  `main`'s tip and merged back (or deleted) before the session ends.
  Two lines carrying overlapping code is the exact mechanism that broke
  the wall run and hid the TASM2 menu entry in December 2025 — never
  again.
- **Work that must not ship yet is parked on a tag**
  (`archive/<name>-<date>`), never a long-lived branch.
- **Deploys happen only from `main`'s tip**, only after the full
  preflight: `npm run deploy` chains `deploy:check` first — the live
  Worker must still serve exactly the bundle the registry's `lastDeploy`
  block records, or the deploy hard-fails (production changed outside
  the process; investigate and re-land before clobbering). Then pack
  inputs verified against the roster line
  (`node scripts/restore-spider.mjs --force` byte-verifies the packs),
  out/edge rebuilt from the tip, the full suite green,
  `scripts/preflight_boot.mjs` boots clean and `scripts/menu_drive.mjs`
  reads the roster. Then `npx wrangler@4.173.1 deploy`, and the deploy
  is recorded: worker version and bundle hash in
  `docs/build/DEPLOYMENTS.md`, full sha256 in REGISTRY.md's
  `lastDeploy` block, a tag on the commit.
- **A rollback re-lands what it loses.** The fourteenth record's
  rollback restored an older build and silently dropped two fixes the
  owner had already been given; any rollback is followed by re-landing
  the lost fixes onto `main` before the next owner report.

## Where things live

| Path | What it is |
| --- | --- |
| `src/main.js` | Application bootstrap |
| `src/game/` | Gameplay, movement, controls, courses, routes |
| `src/crowd/` | Multiplayer client: rooms, rendering, interpolation, UI |
| `src/crowd/wire.js` | The multiplayer wire format (shared contract) |
| `worker/` | Cloudflare Worker backend, Durable Objects, D1 SQL |
| `src/crowd/room.js` | Room logic shared by the Worker and the local server |
| `test/` | Node test suite (`npm run test:activity`) and browser tests |
| `tools/` | Island data build and local crowd server |
| `scripts/` | Packing, serving, diagnostics, `agent-context.mjs` |
| `docs/` | Engineering documentation (start at `START-HERE.md`) |

## Committing

**Every commit carries the owner's identity.** Author and committer are
always `nawaf-al-hussain <nawaf-al-hussain@users.noreply.github.com>` —
never an agent persona, never a sandbox default, on every branch including
worktrees. Global and repo-local `git config` are already set to this
identity; before your first commit verify it with
`git var GIT_AUTHOR_IDENT && git var GIT_COMMITTER_IDENT` and never
override it with `-c user.name=...`, environment variables or per-worktree
config without the owner's explicit instruction.

Commit in small, reviewable commits with messages that say what changed
and why. A task branch merges back to `main` (suite green, preflight
passed) or is deleted before the session ends — no branch outlives its
task. Leave the working tree clean and `npm run agent:context` accurate
when your session ends.
