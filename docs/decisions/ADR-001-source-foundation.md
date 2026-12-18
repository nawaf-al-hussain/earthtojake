# ADR-001 — The source foundation is the basis for future development

- **Status:** Accepted
- **Date:** 2026-12-18
- **Deciders:** Project owner; primary engineering agent

## Context

EarthToJake has two unrelated implementations:

1. **`main`** — a reverse-engineering line of work: the original site's
   minified bundle, patched at runtime (`prototype/public/mods/mp.js`,
   `scripts/patch_bundle_*.py`) and served from Vercel, with a separate
   Cloudflare relay (`relay/`) for WebSocket presence. It carries a large
   fleet of diagnostics and a working multiplayer experience (12-player
   rooms, HTTP + WS transports, room clock, locators).
2. **`best` / `foundation/agent-onboarding`** (`deea976`) — a source-based
   implementation of the complete game on top of upstream `61a97dc`, plus a
   single integration commit that brings the crowd: 20 Hz rooms, shared
   pure room logic (browser + Worker + local server), a binary wire
   format, adaptive interpolation, budget-tiered remote rendering, names,
   chat/emotes, room seeking, invite links, and a D1-verified name check.

The histories share **no common ancestor** (verified: `git merge-base` is
empty). A merge is impossible without rewriting one side; the two must be
reconciled feature-by-feature, not by git.

## Decision

`foundation/agent-onboarding` is the primary working branch for all future
development. `main` is preserved as a read-only source of features and
diagnostics, mined through the parity registry
(`docs/migration/LEGACY-FEATURE-PARITY.md`). Upstream is integrated
selectively per `docs/upstream/UPSTREAM-POLICY.md`.

## Rationale

- The source foundation is complete, readable, tested (1031 passing Node
  tests verified on `deea976`) and architecturally ahead: shared pure room
  logic across DO/local/Node, adaptive per-player interpolation with
  event-exact state replay, budget-tiered rendering for phones, verified
  names, rate limiting, and multi-room cities at 60/room.
- The legacy implementation is structurally capped: it mods a minified
  bundle (fragile hooks, fixed bundle names, no test suite of its own), a
  single 12-player room per city, and a Node-only test fleet of probes.
- Feature parity is achievable: every legacy capability is either already
  present in equivalent-or-better form, or is a bounded port (see registry).

## Consequences

- Do not merge `main` into the foundation; never rewrite either branch.
- Legacy capabilities are adopted only through the scoped, tested ports in
  `docs/migration/MIGRATION-PLAN.md`.
- `main`'s diagnostics stay on `main` until individually assessed; they are
  ported per-task, not wholesale.
- The GitHub default branch stays `main` until Phase 6 (owner decision
  after validation — see `docs/migration/MIGRATION-PLAN.md`).
