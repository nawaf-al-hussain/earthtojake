# STATUS — current development state

**Updated:** 2026-12-20 · **Branch:** `foundation/agent-onboarding` @
`51ff13e` — my extrapolation pair (`5b85464`+`648c89a`) fast-forwarded
underneath the spidey agent's PR #2 merge (suite verified 1111/1111, my
areas untouched) ·
**Phase 1 (audit + onboarding) complete · Phase 2 (parity audit) complete ·
Phase 3 (selective integration) in progress: upstream sync #1, the friend
locator and swing-sphere extrapolation implemented and PUSHED. Phase 3.1
(browser validation) attempted 2026-12-18: every asset-less-validatable
check is green; the browser E2E remains asset-blocked with the exact
blocker and owner steps recorded (`docs/build/PRODUCTION-BUILD.md`); the
failing Vercel checks were investigated and are the legacy prototype's
pipelines, not foundation defects (`docs/build/DEPLOYMENTS.md`).**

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
  upstream tip (`92305da`). Upstream has since moved — `1b6f4f6` (#115) and
  `260da52` (#116) await evaluation as sync #2 candidates (not adopted
  this phase, per brief).
- Friend locator implemented client-side (`src/crowd/locator.js` +
  `overlays.js`), wire/room/worker untouched; eight new tests.
- Swing-sphere extrapolation implemented (`5b85464`): a swinging ghost
  carried past the newest state turns on the rope's sphere (Rodrigues,
  `src/crowd/trace.js` `swung()`) instead of drifting straight off the
  arc; 4 golden tests first, gate **1062/1062**; the legacy's
  decaying-velocity carry for non-swinging motion deliberately not ported
  (`docs/migration/LEGACY-FEATURE-PARITY.md` §5); visual latency check
  pending the asset chain.
- All Phase 2/3 work PUSHED: `foundation/agent-onboarding` fast-forwarded
  `694860a → 416c782` on origin (no force, no main push); every commit
  authored and committed as `nawaf-al-hussain`.
- Build chain advanced one step in the asset-less environment:
  `npm run sound` is green (FFmpeg 7.1.5 + libmp3lame, 17 MP3s) — the audio
  half of the vite gate now passes; `npm run pack` remains the wall
  (`Missing out/scans/Carla.glb`). The dev/serve path is gated too:
  `npm run dev` runs a full gated build first (demonstrated 2026-12-18) —
  no un-gated browser path exists by design.
- Live room smoke green: `tools/crowd/server.mjs` (real worker module +
  `room.js`) with 3 bots answers `/crowd`; wire round-trip pass.
- Vercel status checks investigated: `Vercel – prototype` and
  `Vercel – output` are the legacy prototype's deployment pipelines firing
  on every branch push — green on `main`, red on foundation, irrelevant to
  foundation health (`docs/build/DEPLOYMENTS.md`).
- Parity revisit: HTTP fallback transport Rejected → **Deferred** (evidence
  recorded); rope fallback Rejection **re-validated**. All 16 audited
  legacy features carry explicit statuses.
- Every commit authored as `nawaf-al-hussain` (standing order, AGENTS.md).
- SpiderFuser mode task branch `task/spidey-mode` (private-study scope, no
  game art committed): the 1:1 swing-math port, the clip-bake pipeline, the
  applied entry (`?mode=spidey` + the pause card's Spider switch), and Phase
  3's three steps — the real grapple search on the city's own collision
  (building-top corners, serialized grappleSearch gates, occlusion budget),
  the skinned character loader (owner-local GLB, 246 usable baked actions,
  the serialized SwingEnd tables driving release, Idle/Sprint/Fall/Land
  mirrored off the shared motor), and the facing slerp (`LookRotation *
  roll` banked at `moveBlend * 7 * dt`, no snap) — `docs/spidey/` for the
  full ledger. Gate on that branch: **1107/1107**
  (`docs/agents/TESTING.md`). Browser pass still asset-blocked; character
  GLB stays owner-local.
- Multi-agent merge verified (2026-12-20): the spidey agent's PR #2 merged
  onto the extrapolation head with zero touches under `src/crowd/` or the
  migration/plan docs, append-only rows on both sides — gate on the merged
  head **1111/1111**. Live-deployment fingerprint
  (`https://swing.ghostcity-mp.workers.dev`, the animation line's
  2026-12-18 Worker deploy): the **friend locator is live** (lazy crowd
  chunk); the **extrapolation (`5b85464`) and spidey mode are in no
  deployed bundle** — shipping them takes a coordinated redeploy
  (`docs/build/DEPLOYMENTS.md` §2026-12-20).

## Blockers

- **Full client build is asset-blocked in asset-less environments:**
  `npm run pack` needs `out/scans/Carla.glb` (licensed Renderpeople
  archives + Blender 5.2 + ImageMagick — none available here, and the
  archives cannot be downloaded without the license); every `vite build`
  mode, the browser E2E suite and the wrangler dry-run's asset step are
  downstream of it. Audio is no longer blocked (`npm run sound` green).
  Exact requirements, what WAS validated without the assets (Node suite,
  wire, worker-only wrangler dry-run, live room smoke, 1328-file syntax
  sweep) and the owner's local steps: `docs/build/PRODUCTION-BUILD.md`.
  Any release gate must run on an asset-equipped machine.
- **Legacy `main` embeds a plaintext Vercel API token** in
  `scripts/wait_vercel.py` (foundation source verified clean; discovered
  2026-12-18 during the check investigation). The owner should revoke that
  token; details without the value: `docs/build/DEPLOYMENTS.md`.

## Next tasks (ordered; details in `docs/migration/MIGRATION-PLAN.md`)

1. Owner: complete the asset chain on an asset-equipped machine per
   `docs/build/PRODUCTION-BUILD.md` (`npm ci` → rig → `npm run pack` →
   `npm test`), then the friend-locator browser pass — the 13-point list
   in `docs/plans/FRIEND-LOCATOR.md` §Validation status — recorded in
   `docs/agents/TESTING.md`.
2. Sync #2 evaluation: upstream `1b6f4f6` (#115) + `260da52` (#116) →
   registry → selective port, per the upstream policy.
3. Shared room clock (parity #10, P3) — one scoped task per
   `docs/agents/WORKFLOW.md`; contract-changing (wire), so it needs the
   owner note and approval first. Swing-sphere extrapolation is done
   (`5b85464`); the fake WS peer probe (task 4) is a low-risk alternative
   that needs no contract change.
4. Phase 4 identity/deployment review (branding strings, `wrangler.jsonc`
   D1 id, domain assumptions) before any production cutover; revoke the
   legacy Vercel token (`docs/build/DEPLOYMENTS.md`).

