# Branch audit — verified 2026-12-18

All facts below were read live from the repository on 2026-12-18
(`git ls-remote` equivalent via fresh clone + `fetch upstream`). Re-verify
with `npm run agent:context` and `git fetch origin && git fetch upstream`
before relying on them; this file is a snapshot, not live state.

## Branches and heads (verified)

| Branch | Head (full SHA verified) | Claim in the brief | Match |
| --- | --- | --- | --- |
| `main` (default) | `6993a8afa1da7d0f169129874d777fbc88e75659` | `6993a8a…` | ✅ |
| `best` | `deea9764866e703d48f02ab9c6e11209d5e89d12` | `deea976…` | ✅ |
| `foundation/agent-onboarding` | `deea9764866e703d48f02ab9c6e11209d5e89d12` (identical to `best`) | `deea976…` | ✅ |
| `mp-port` | `a0da9a6c82a9153a4f5ddafb85d5f817f4c9a10c` | (unspecified) | recorded |
| `anim/quick-wins` | `65ffb02bf6b09687ad45de811659966ca4fe2ee1` | (unspecified) | recorded |
| `upstream/main` (swingverse) | `92305da` at fetch time | baseline `61a97dc…` used by `best` | ✅ baseline verified as parent of `deea976` |

## History relationships (verified)

- `git merge-base main foundation/agent-onboarding` → **empty**: the two
  implementations share no common ancestor. The brief's warning is
  correct; blind merges are impossible without fabrication. Do not attempt.
- `foundation/agent-onboarding` = upstream `61a97dc` (#112) + exactly one
  commit, `deea976` "mp — the two crowds made one: the upstream room, our
  twenty updates, chat and emotes on top." The whole multiplayer
  integration is that single commit.
- `mp-port` is the earlier fork-crowd integration (its message: "the
  fork's crowd: twenty updates a second, chat and emotes, the locator, the
  link chip, pinned rooms") — historical, superseded by `deea976`.
- Working tree on a fresh clone of `deea976`: clean. No agent documentation
  existed (`docs/` contained only `preview.webp`, `screenshot.jpg`,
  `stats.md`) — the onboarding system in this session's commits is the
  first, so there is no duplicate documentation system to reconcile.

## What each branch is

| Branch | Character | Disposition |
| --- | --- | --- |
| `main` | Legacy bundle-mod implementation: `prototype/` (patched minified game + mods + Vercel API + Neon SQL), `relay/` (CF Worker+DO WS relay), `report/` (reverse-engineering notes), `extracted/`, `reference/`, `tools/` (python extraction/validation), `scripts/` (~30 mp diagnostics: latency/sync/cap/rope probes, fake peers, prod E2E). | Preserve untouched; mine features per the parity registry. |
| `best` / `foundation/agent-onboarding` | Source foundation (see ADR-001). | Working branch. |
| `mp-port` | Earlier multiplayer integration attempt on the source line. | Historical; consult if a parity question arises, do not build on it. |
| `anim/quick-wins` | Animation experiments ("fixed-step mixer, stride-calibrated locomotion, procedural pose layer"). | Unassessed; evaluate before touching `src/player/` animation. |

## Upstream position (verified)

`upstream/main` = `92305da` (#114). Commits since the `61a97dc` baseline:
`565c349` (#113, scenery array release) and `92305da` (#114, lazy car
records). Both stat-reviewed, pending full evaluation — see
`docs/upstream/SYNC-LOG.md` and the adoption registry.

## Verification method recorded

`git clone` (fresh), `git branch -a -v`, `git rev-parse` per branch,
`git merge-base`, `git log --oneline` on `foundation/agent-onboarding`
(first three commits inspected), `git ls-tree -r` file listings of both
implementations, `git fetch upstream` + `git log upstream/main`,
stat-level `git show` of the two pending upstream commits.
