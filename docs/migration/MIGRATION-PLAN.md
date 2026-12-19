# Migration plan — ordered backlog

Derived from `LEGACY-FEATURE-PARITY.md` (evidence) and
`FEATURE-ADOPTION.md` (decisions). Priorities weigh user-visible impact,
technical value, regression risk and effort. Phases follow the project
brief; each task runs under a scope contract (`docs/agents/WORKFLOW.md`).

## Phase 1 — Audit and documentation ✅ complete (2026-12-18)

- [x] Live branch/commit audit → `BRANCH-AUDIT.md` (all brief claims verified)
- [x] AGENTS.md + docs system (`START-HERE`, `ARCHITECTURE`, `DEVELOPMENT`,
      `agents/*`, `upstream/*`, `decisions/ADR-001`)
- [x] `npm run agent:context` (offline, live facts)
- [x] Baseline tests: 1031/1031 pass on `deea976`; build's asset
      dependency documented honestly (`agents/TESTING.md`)

## Phase 2 — Legacy feature parity ✅ complete (2026-12-18)

- [x] Feature parity registry (`LEGACY-FEATURE-PARITY.md`, 16 features +
      extras + unknowns)
- [x] Diagnostics preserved on `main` untouched; per-task porting policy
- [x] Ordered backlog (this file)

## Phase 3 — Selective feature integration (in progress)

Ordered tasks. Each: scope contract → implementation → tests (recorded) →
registry row → integration review. **Done so far:** upstream sync #1
(`46c8521`, `105fe33`) and task 1, the friend locator (`4c67a71`) — all
pushed (`foundation/agent-onboarding` @ `416c782`). **Phase 3.1 browser
validation attempted 2026-12-18:** every asset-less-validatable check
green; the browser E2E (task 0) stays blocked on the licensed-asset chain
(`docs/build/PRODUCTION-BUILD.md`).

| # | Task | Why now | Risk | Effort |
| --- | --- | --- | --- | --- |
| 0 | **Baseline gate on an asset-equipped machine**: `npm run pack`, `npm run build`, `npm test` (browser suite incl. crowd E2E). Unblocks release credibility. | Asset-blocked environments cannot verify rendering claims | Low | Low (if assets at hand). Progress: `npm run sound` green 2026-12-18; pack → build → browser remain blocked on `out/scans/Carla.glb` |
| 1 | **Friend locator** (through-wall chips + edge chevron) — **done**: `4c67a71`, 8 tests, validation map in `docs/plans/FRIEND-LOCATOR.md` §Validation status; browser pass still pending task 0 | Highest user-visible legacy gap; UI-only, no contract changes | Medium (projection math, budget interplay) | M |
| 2 | **Swing-sphere extrapolation** in `trace.js` — **done**: `5b85464`, 4 golden tests first (sphere invariant, snap-back, fallbacks, pause), one old linear assertion corrected; Rodrigues rotation on the rope sphere, wire/room/worker untouched; visual latency check pending task 0 | Removes arc drift under latency; bounded pure-function change | Medium (shared interpolation path; golden tests first) | M |
| 3 | **Shared ambient room clock** (design first, then wire addition) | Signature legacy feature (synchronized city); needs contract-level care | High (wire + timing consumers) | L |
| 4 | **Fake WS peer probe** ported from legacy (`fake_swing_ws_peer.mjs` idea) as a Node test harness for crowd streams | Makes 2–4 testable deterministically | Low | S |
| 5 | **Latency probe** (port concept of legacy `mp_latency_probe*`) to validate 1–3 under simulated RTT/jitter | Regression guard for interpolation changes | Low | S |
| 6 | Product decision: **solid ghosts** (#14) and **spectator mode** (#12) | Owner preference; both deferred pending input | — | — |

Rules for every task: one contract changed at a time; additive wire
changes only (state-format consumers must tolerate unknown additions per
`wire.js` conventions); preserve existing behavior unless the task is the
deliberate improvement; regression tests land with the change.

## Phase 4 — Deployment and identity (not started)

Checklist (validate in production order, never blind-edit):

- [ ] Branding sweep: `package.json` `name` (still `swingverse`), page
      titles/meta in `index.html`, share images in `share/`, `art/`
      references, FUNDING file, README identity — one deliberate pass.
- [ ] Domain/URL assumptions: `HOME`, `PLAY_ORIGIN`, invite-link origin
      (`rooms.js`), embedders allowlist (`worker/index.js`).
- [ ] Worker configuration: `wrangler.jsonc` D1 `database_id` is
      account-specific — confirm it is the intended EarthToJake database
      before cutover; document the create/apply steps for a fresh deploy.
- [ ] Secrets: none in the foundation source (verified by inspection);
      keep it that way — deployment env vars stay in the Cloudflare
      dashboard, never in the repo. **Exception found 2026-12-18:** the
      LEGACY `main` tree embeds a plaintext Vercel API token in
      `scripts/wait_vercel.py` (foundation has no such file; value
      withheld) — owner should revoke it; see `docs/build/DEPLOYMENTS.md`.
- [ ] Build/deploy pipeline: `npm run deploy` (pack → edge → wrangler)
      exercised end-to-end once on a staging Worker before touching
      production settings.

## Phase 5 — Long-term development (continuous)

- Maintain `FEATURE-ADOPTION.md` with every divergence and adoption.
- Sync log entries per upstream sync (`upstream/SYNC-LOG.md`); rebase
  `baseline.json` as it moves.
- Feature work through scoped agent tasks; reusable generic fixes go
  upstream per `upstream/CONTRIBUTING-UPSTREAM.md`.
- Keep `docs/STATUS.md` and `docs/DEVELOPMENT.md`'s baseline table current.

## Phase 6 — Default branch decision (blocked until Phases 3–5 land)

Requires, all verified:

1. Backlog items 0–3 either done or consciously rejected with rationale.
2. Full build + browser E2E + multiplayer smoke green on an
   asset-equipped machine (recorded in `agents/TESTING.md`).
3. A production deployment of the foundation exercised (Phase 4 checklist).
4. Legacy functionality each either ported, replaced by an equivalent, or
   consciously retired in the registry.
5. A migration PR (or equivalent reviewed change) prepared; the owner
   flips the GitHub default branch manually — **never automatic**.
