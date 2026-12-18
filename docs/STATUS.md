# STATUS — current development state

**Updated:** 2026-12-18 · **Branch:** `foundation/agent-onboarding` ·
**Phase 1 (audit + onboarding) complete · Phase 2 (parity audit) complete ·
Phase 3 (selective integration) not started.**

Keep this file short and current — `npm run agent:context` reads it verbatim
into its report. An agent finishing a session should update the phase line,
Blockers and Next tasks, and note it in the session's commit message.

## What exists now

- Source foundation verified: `foundation/agent-onboarding` == `best` ==
  `deea976`, whose parent is upstream `61a97dc` (single integration commit
  "mp — the two crowds made one" on top of upstream).
- Engineering docs: `AGENTS.md`, `docs/START-HERE.md`, `ARCHITECTURE.md`,
  `DEVELOPMENT.md`, upstream policy/registry/log, agent workflow docs,
  `docs/migration/` (branch audit, legacy parity, migration plan).
- `npm run agent:context` — offline, live-facts onboarding report.
- Baseline: `npm run test:activity` = 1031/1031 pass on `deea976`
  (2026-12-18; see `docs/DEVELOPMENT.md`).

## Blockers

- **Full client build is asset-blocked in asset-less environments:**
  `npm run pack` needs `out/scans/Carla.glb` (licensed Renderpeople archives
  + Blender 5.2, not in the repository). `vite build` and the browser E2E
  suite are downstream of it. Any release gate must run on a machine with
  the assets. Node-side tests are unaffected.
- No upstream sync performed yet; two upstream commits (`565c349`, `92305da`)
  are pending evaluation (see `docs/upstream/SYNC-LOG.md`).

## Next tasks (ordered; details in `docs/migration/MIGRATION-PLAN.md`)

1. Run the full build + browser E2E on an asset-equipped machine; record in
   `docs/agents/TESTING.md`.
2. Upstream sync #1: evaluate and likely adopt `565c349` (#113) and
   `92305da` (#114) — scenery memory work with their own tests.
3. Priority integration backlog (friend locator, swing-sphere
   extrapolation, shared ambient room clock) — one scoped task each, per
   `docs/agents/WORKFLOW.md`.
4. Phase 4 identity/deployment review (branding strings, `wrangler.jsonc`
   D1 id, domain assumptions) before any production cutover.
