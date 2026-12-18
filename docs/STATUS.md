# STATUS — current development state

**Updated:** 2026-12-18 · **Foundation:** `foundation/agent-onboarding` @
`79d560d` (merged into the feature branch) ·
**Feature branch:** `feature/character-animation-system` @ the
stabilization head — foundation synced, Spider-Man animation system
stabilized: light figures for phones/low tiers implemented (the size-0
pool regression fixed and regression-tested), crouch documented as a
contextual animation (the game has no crouch control), suite 1083/1083,
the 18-state headless sweep green, the figure pose-scale calibration
wanting the in-game pass (report: `docs/plans/SPIDER-ANIMATION.md`;
Vercel check failures are the legacy prototype's pipelines,
`docs/build/DEPLOYMENTS.md`).**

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
  `docs/plans/FRIEND-LOCATOR.md`, `docs/plans/SPIDER-ANIMATION.md`,
  `docs/build/PRODUCTION-BUILD.md`, `docs/build/DEPLOYMENTS.md`.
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
- All Phase 2/3 work PUSHED: `foundation/agent-onboarding` fast-forwarded
  `694860a → 416c782 → 79d560d` on origin (no force, no main push); every
  commit authored and committed as `nawaf-al-hussain`.
- Build chain advanced one step in the asset-less environment:
  `npm run sound` is green (FFmpeg 7.1.5 + libmp3lame, 17 MP3s) — the audio
  half of the vite gate now passes; `npm run pack` remains the wall
  (`Missing out/scans/Carla.glb`). The dev/serve path is gated too:
  `npm run dev` runs a full gated build first (demonstrated 2026-12-18) —
  no un-gated browser path exists by design.
  **Update, later on 2026-12-18: the wall is down in this environment.**
  The scan the pack wants is committed on legacy `main`
  (`extracted/scene-uncompressed.glb`: node `Carla`, 88-joint skin, a
  `Walk` clip) — copied to `out/scans/Carla.glb` unmodified, `npm run pack`
  passed, and the **full `vite build --mode edge` passed for the first
  time here**. Person bodies: Tam and Nia rebuilt with the repo's own
  `scripts/person.py` from MPFB 2's CC0 data (sparse clone, src/mpfb/data),
  giving real `out/scans/people/{tam,nia}.glb`; Kai stays unbuilt (his
  `face` entry needs ICT FaceKit, whose GitHub repository no longer
  exists). Local headless Chromium: Spider-Man plays on the summit; a
  booted-as-Tam client renders Tam (beanie, hood) cleanly.
- Live room smoke green: `tools/crowd/server.mjs` (real worker module +
  `room.js`) with 3 bots answers `/crowd`; wire round-trip pass.
- **The game is deployed to the real Worker** (owner-supplied Cloudflare
  API token, at the owner's request): `npm run edge` →
  `npx wrangler@4.173.1 deploy` → **https://swing.ghostcity-mp.workers.dev**
  with `CROWD_ROOM` DO, `PLAY` D1 (`swing-play`, the committed id),
  `CROWD=on`; 22 assets + scene blocks served. Verified live: `/` 200,
  `/crowd` "on", encrypted `/scene/*` POST delivery (400 on a bad
  handshake, as designed). Headless Chromium on the URL: Spider-Man plays;
  Tam boots and renders; the crowd wire was exercised from a script
  (`scripts/fake_player.mjs`, outside the repo) — WELCOME/frames/room
  census all correct, and a live Tam player was seen mid-city. The one
  thing the sandbox cannot hold is two WebGL pages at once (context loss),
  so the two-characters-in-one-view screenshot waits for a real GPU;
  single-client views of both characters are captured. The wire is 1/64 m
  fixed point — writeState scales metres.
- Vercel status checks investigated: `Vercel – prototype` and
  `Vercel – output` are the legacy prototype's deployment pipelines firing
  on every branch push — green on `main`, red on foundation, irrelevant to
  foundation health (`docs/build/DEPLOYMENTS.md`).
- **Spider-Man animation system** (`feature/character-animation-system`):
  the supplied TASM2 character plays in the rook slot on its own Biped rig
  behind a clip state machine (`src/player/spider/`), driven by the motor
  locally and by the same trace.js actions remotely — no protocol change.
  Pack built by `scripts/spider.mjs` from the owner's archive files
  (`out/scans/spiderman/`, never committed); procedural character remains
  the automatic fallback. Dev-only preview: `tools/spider/preview.mjs`.
  Stabilized: light figures from the spider's own recorded stances now
  render on phones and at distance (the size-0 pool regression fixed),
  the retarget gained a name-alias layer, `lightest()` copies quantized
  attributes raw, crouch stays a contextual animation (windup/perch — no
  crouch control exists), the wall stance's baked pitch stood upright.
  Verified: suite **1083/1083**, 1505-file syntax sweep, wire pass, the
  18-state headless sweep, figures rendered in headless Chromium
  (`?figures=1`); the figure pose-scale calibration is the documented
  in-game follow-up.
- Parity revisit: HTTP fallback transport Rejected → **Deferred** (evidence
  recorded); rope fallback Rejection **re-validated**. All 16 audited
  legacy features carry explicit statuses.
- Every commit authored as `nawaf-al-hussain` (standing order, AGENTS.md).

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
  Any release gate must run on an asset-equipped machine. The Spider-Man
  pack itself is independent of that gate (`scripts/spider.mjs` + the
  dev-only preview run without Carla).
  **Update, later on 2026-12-18: for builds in THIS environment the block
  is lifted by legacy `main`'s committed `extracted/scene-uncompressed.glb`
  (the owner's own artifact, already in the repository) used as
  `out/scans/Carla.glb`, and Tam/Nia by `scripts/person.py` + MPFB's CC0
  data. Regenerating the scan from the Renderpeople FBX sources still
  needs the license; Kai needs ICT FaceKit, whose repository is gone.**
- **Legacy `main` embeds a plaintext Vercel API token** in
  `scripts/wait_vercel.py` (foundation source verified clean; discovered
  2026-12-18 during the check investigation). The owner should revoke that
  token; details without the value: `docs/build/DEPLOYMENTS.md`.

## Next tasks (ordered; details in `docs/migration/MIGRATION-PLAN.md`)

1. Owner: complete the asset chain on an asset-equipped machine per
   `docs/build/PRODUCTION-BUILD.md` (`npm ci` → rig → `npm run pack` →
   `npm test`), then the friend-locator browser pass and the Spider-Man
   in-game pass (local play, two-client multiplayer, low-tier LOD) —
   recorded in `docs/agents/TESTING.md`.
2. Sync #2 evaluation: upstream `1b6f4f6` (#115) + `260da52` (#116) →
   registry → selective port, per the upstream policy.
3. Spider follow-ups, in rough order: calibrate clip native paces against
   the game's gait anchors in play (estimates in `clips.js`); record light
   figures from the Spider-Man clips so distant players keep the suit;
   extend swing lean with `swing_basic_up`/tension; vault and swim polish
   (no swim clips shipped with the asset).
4. Swing-sphere extrapolation (parity #5, P2) or shared room clock (#10,
   P3) — one scoped task each, per `docs/agents/WORKFLOW.md`; still gated
   behind the browser-validation milestone (brief §7).
5. Phase 4 identity/deployment review (branding strings, `wrangler.jsonc`
   D1 id, domain assumptions) before any production cutover; revoke the
   legacy Vercel token (`docs/build/DEPLOYMENTS.md`).
