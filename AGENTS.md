# AGENTS.md — rules for every coding agent on EarthToJake

EarthToJake is an independently maintained downstream of
[swingverse](https://github.com/earthtojake/swingverse). It has its own
identity, roadmap and multiplayer experience. Upstream is a source of
improvements to evaluate, never an authority to copy wholesale.

## Before you touch any code

1. Read [`docs/START-HERE.md`](docs/START-HERE.md) first.
2. Read [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) for the subsystem you
   will touch, and [`docs/upstream/FEATURE-ADOPTION.md`](docs/upstream/FEATURE-ADOPTION.md)
   before implementing anything that upstream or legacy `main` may already
   have solved.
3. **Start every session from a fresh context — mechanically.** Bootstrap a
   brand-new clone with
   `npm run agent:fresh-session -- --branch <your-branch> --agent <domain>`
   or, in an existing clone, run
   `npm run agent:preflight -- --agent <domain>` BEFORE anything else.
   Preflight fetches origin and hard-fails (exit 1 stale / 2 coordination /
   3 environment) on a behind, diverged, unshared-history, dirty or
   mis-owned state, then runs `agent:context` for you. A failed preflight
   is a stop — never work around one. See
   [`docs/agents/FRESH-SESSION.md`](docs/agents/FRESH-SESSION.md).
4. Run `npm run agent:context` — it prints the branch, commit, working-tree
   state, test commands, and current status from live repository data
   (preflight already ran it; re-run it whenever you resume a session).
5. Inspect `git status` and confirm you are on the branch your task
   assigned you. The default working branch is `foundation/agent-onboarding`.
6. Read the code you are about to change, and its callers, before editing it.
7. Open [`docs/agents/REGISTRY.md`](docs/agents/REGISTRY.md) — the live
   agent registry — and check in with an entry before your first commit.
   It carries the current branch map, the active scopes, and the shared
   Worker's deployment ledger.

## Working rules

- **Never assume upstream is better.** Evaluate every upstream or legacy
  change for compatibility, quality, performance and relevance. Record the
  decision in the adoption registry, including deliberate rejections.
- **Never blindly overwrite local implementations.** The source foundation
  often solves a problem differently and on purpose.
- **Never blindly merge `main` into the foundation.** The two histories have
  no common ancestor; `main` is audited feature-by-feature instead
  ([`docs/migration/LEGACY-FEATURE-PARITY.md`](docs/migration/LEGACY-FEATURE-PARITY.md)).
- **Do not edit generated or packed output** (`out/`, `data/island/*.bin`,
  `share/`) when source files exist. Regenerate with the tools instead.
- **Preserve contracts.** Player-state representation, the wire protocol
  (`src/crowd/wire.js`), actor lifecycle, movement interfaces, Worker API and
  D1 schema, game-loop timing and rendering lifecycle are shared contracts.
  See [`docs/agents/PARALLEL-WORK.md`](docs/agents/PARALLEL-WORK.md). Changing
  one requires documentation and advance notice to affected agents.
- **Work only within your assigned scope** (worktree + branch + file list).
  If your task needs a file outside your scope, coordinate first.
- **Preflight before work; re-preflight after every merge.** Run
  `npm run agent:preflight` at session start, after any `git fetch` or
  pull, and after a merge lands on your line. It refuses stale clones,
  unshared history, dirty worktrees and branches the registry gives to
  someone else. Those failures are the guardrail working as intended, not
  an obstacle: fix the state it names, never bypass it.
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

## Live coordination (the registry)

The rules above are static; the live state of who-is-doing-what lives in
[`docs/agents/REGISTRY.md`](docs/agents/REGISTRY.md):

- **Check in at session start, check out when your session ends** (template
  in the file). Git history records what changed; the registry records who
  is working on what, on which branch, right now.
- **The shared Worker deployment is live state, not git.**
  swing.ghostcity-mp.workers.dev is the one deployment every agent and the
  owner verify against, and deploys are last-writer-wins: publishing from
  your tree overwrites whatever the last agent deployed, merged or not.
  Deploy to the shared Worker only from `main` (or with the owner's
  explicit approval), and log every deploy in the registry — branch,
  commit, what changed.
- **Verify work-in-progress locally** (`npm run build && npm run preview`
  serves the game through a local Worker) — never by deploying a WIP
  branch to swing.
- **Credentials never travel through chat, issues, or commits.** See the
  registry's rules for how deploy credentials move.
- **Branch status lives in the registry too** (merged / active / stale).
  Do not restart or reuse a branch listed there without saying so in a
  new entry.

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

**Preflight also guards this identity.** `npm run agent:preflight` fails
when repo `git config` no longer matches the identity above — fix it with
the two `git config` lines preflight prints, never by overriding with
`-c` or environment variables.

Commit to your assigned branch in small, reviewable commits with messages
that say what changed and why. Push only to `origin` branches you were
assigned — never `main`. Leave the working tree clean and
`npm run agent:context` accurate when your session ends.
