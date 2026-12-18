# STATUS — current development state

**Updated:** 2026-12-18 · **Branch:** `foundation/agent-onboarding` ·
**Phase 1 (audit + onboarding) complete · Phase 2 (parity audit) complete ·
Phase 3 (selective integration) in progress: upstream sync #1 done and the
friend locator implemented — commits local, push and browser E2E pending.**

Keep this file short and current — `npm run agent:context` reads it verbatim
into its report. An agent finishing a session should update the phase line,
Blockers and Next tasks, and note it in the session's commit message.

## What exists now

- Source foundation verified: `foundation/agent-onboarding` == `best` ==
  `deea976`, whose parent is upstream `61a97dc` (single integration commit
  "mp — the two crowds made one" on top of upstream).
- Engineering docs: `AGENTS.md`, `docs/START-HERE.md`, `ARCHITECTURE.md`,
  `DEVELOPMENT.md`, upstream policy/registry/log, agent workflow docs,
  `docs/migration/` (branch audit, legacy parity, migration plan),
  `docs/plans/FRIEND-LOCATOR.md`, `docs/build/PRODUCTION-BUILD.md`.
- `npm run agent:context` — offline, live-facts onboarding report.
- Baseline re-verified by execution: `npm run test:activity` = 1031/1031 on
  the session's starting HEAD, 1050/1050 after upstream sync #1, and
  **1058/1058** with the friend locator (log: `docs/agents/TESTING.md`).
- Upstream sync #1: `565c349` (#113) + `92305da` (#114) adopted as clean
  patches (`46c8521`, `105fe33`); the branch is content-equal to the
  upstream tip (`92305da`), which is still upstream's head.
- Friend locator implemented client-side (`src/crowd/locator.js` +
  `overlays.js`), wire/room/worker untouched; eight new tests.
- Parity revisit: HTTP fallback transport Rejected → **Deferred** (evidence
  recorded); rope fallback Rejection **re-validated**. All 16 audited
  legacy features carry explicit statuses.
- Every commit authored as `nawaf-al-hussain` (standing order, AGENTS.md).

## Blockers

- **Push credentials:** the sandbox session holds no `GH_TOKEN`; commits
  through the docs commit are local only (branch ahead 5). The owner
  re-supplies a token — rotate the previously exposed ones — and the
  branch pushes fast-forward, no force needed.
- **Full client build is asset-blocked in asset-less environments:**
  `npm run pack` needs `out/scans/Carla.glb` (licensed Renderpeople
  archives + Blender 5.2, not in the repository); every `vite build` mode,
  the browser E2E suite and the wrangler dry-run's asset step are
  downstream of it. Exact requirements, what WAS validated without them
  (worker bundle via a worker-only wrangler dry-run, 1328-file syntax
  sweep) and the owner's local steps: `docs/build/PRODUCTION-BUILD.md`.
  Any release gate must run on an asset-equipped machine.

## Next tasks (ordered; details in `docs/migration/MIGRATION-PLAN.md`)

1. Push `foundation/agent-onboarding` (owner token) — five commits,
   fast-forward.
2. Full build + browser E2E — including a friend-locator smoke check — on
   an asset-equipped machine; record in `docs/agents/TESTING.md`.
3. Swing-sphere extrapolation (parity #5, P2) or shared room clock (#10,
   P3) — one scoped task each, per `docs/agents/WORKFLOW.md`.
4. Phase 4 identity/deployment review (branding strings, `wrangler.jsonc`
   D1 id, domain assumptions) before any production cutover.
