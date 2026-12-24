# STATUS — current development state

**Updated:** 2026-12-24 · **Integration line:** `main` @ afae583 + this
session — the cadence keys renamed moves and keeps a wall run's feet live
(below-the-waist draws like a roof run; `test/figure.test.mjs` regression
cases; 1231/1231), the wall-run stride fix re-verified on a fresh capture
build (`scripts/verify_wallrun.mjs`), and the TASM2 spider pack came home:
`scripts/restore-spider.mjs` recovers all packs from the live bundle by
their content-hash slugs (105/105) and the sandbox's held pack proved
byte-exact the production TASM2 (`3b45a4be59bab7d6`, the 2026-12-21
four-pack deploy's). The edge bundle is rebuilt with 106 packs + the scene
(107 blocks, bundle `index-OA231jJg.js`) and preflighted through the
production pack protocol (`scripts/boot_proxy.js`): `?who=spider` and
`?who=rook` boot to `dawn=ready`, zero page errors, the suited figure on
the pad. **Deployed** the same day a fresh owner token arrived: the
preflighted edge went up as-is, bundle `index-OA231jJg.js` live
byte-identical, worker version `3436d27d-c33c-44bb-949f-09784281833d`;
the handshake probe (`scripts/probe-live.mjs`, now committed) serves
spider `3b45a4be59bab7d6-0` and a roster control block; full boots on
production show the city and the suited TASM2 figure on the pad, zero
page errors (`docs/build/DEPLOYMENTS.md` eighth record, closed). The
animation line resumed on the consulted order: the zip's gather now plays
in time at the zip's own 48-78 m/s (the old fixed 4.5 metre window held
the tuck inside a single drawing) and the arrival follows the line — the
perch fold above the chest, a run-through below it so the step that
follows plants where the eye already looks (`test/zip-arrival.test.mjs`
pins both at the frame they happen; 1235/1235; the next routine deploy
carries it). The consultation's P1 continued: the trick command (B opens a
presentation gate the flourishes answer — a plain fall with room draws the
tucked vocabulary on the release cadence; drawn and heard only, local only,
the motor never moves for it — `test/air-trick.test.mjs`), the swing's
timing (the chained-cast gesture builds and saturates at the fourth link,
the pose rides the crest a beat past the apex, the gaze takes a corner
before the shoulders bank into it — `test/swing-polish.test.mjs`), and the
landing's takes and taps (the roll's over-the-shoulder second take picked
by the seeded variation, the three-point's far palm rides the blow and
lifts with the eyes — `test/landing-takes.test.mjs`; 1244/1244). Still
queued: perch variants, the held web-line idle, and the catch-envelope
split last; the Hold and Toggle-Maintain trick-gate modes wait for the
settings pass.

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
- Swing-sphere extrapolation implemented (`5b85464`): a swinging ghost
  carried past the newest state turns on the rope's sphere (Rodrigues,
  `src/crowd/trace.js` `swung()`) instead of drifting straight off the
  arc; 4 golden tests first, gate **1062/1062**; the legacy's
  decaying-velocity carry for non-swinging motion deliberately not ported
  (`docs/migration/LEGACY-FEATURE-PARITY.md` §5); visual latency check
  pending the asset chain.
- All Phase 2/3 work PUSHED: `foundation/agent-onboarding` fast-forwarded
  `694860a → 416c782 → 79d560d → 5b85464/648c89a → PR #2 (51ff13e) →
  b86568e` on origin (no force, no main push); every
  commit authored and committed as `nawaf-al-hussain`.
- Build chain GREEN through the edge dry-run in the asset-less environment
  (2026-12-20): `npm run sound` (17 MP3s), `npm run pack` with
  `out/scans/Carla.glb` sourced from legacy `main`'s committed scan (the
  animation line's documented deploy input), `vite build --mode edge`, and
  `wrangler deploy --dry-run` against the real config — the only step left
  is `deploy` itself, blocked on a valid owner Cloudflare token
  (`docs/build/PRODUCTION-BUILD.md` §2026-12-20). The dev/serve path is
  gated the same way and now unblocked too: `npm run dev` runs a full gated
  build first (demonstrated 2026-12-18). Person bodies: Tam and Nia rebuilt
  with the repo's own `scripts/person.py` from MPFB 2's CC0 data; Kai stays
  unbuilt (his `face` entry needs ICT FaceKit, whose GitHub repository no
  longer exists).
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

- The eighth record's deploy landed at worker `3436d27d-c33c-44bb-
  949f-09784281833d` (TASM2 live, verified by the P-256 handshake probe
  and full boots — `docs/build/DEPLOYMENTS.md` eighth record, closed).
  The zip-arrival animation work rides the next routine deploy.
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
   (no swim clips shipped with the asset); the spidey mode's browser pass
   on an asset-equipped machine (the SpiderFuser GLB stays owner-local).
4. Shared room clock (parity #10, P3) — one scoped task per
   `docs/agents/WORKFLOW.md`; contract-changing (wire), so it needs the
   owner note and approval first. Swing-sphere extrapolation is done
   (`5b85464`); the fake WS peer probe (task 4) is a low-risk alternative
   that needs no contract change.
5. Phase 4 identity/deployment review (branding strings, `wrangler.jsonc`
   D1 id, domain assumptions) before any production cutover; revoke the
   legacy Vercel token (`docs/build/DEPLOYMENTS.md`).

## 2026-12-23 — the animation viewer + the rewind hazard fixed

The sandbox's snapshot restores kept rewinding this repo directory (branch to
`500616c`, `out/` stale) — diagnosis recorded, no in-sandbox process to stop.
The durable fix: origin/main is authoritative (`scripts/heal-earthtojake.sh`
outside the repo restores tree + packs + rebuilds in one command; the capture
hook is committed — `c4bc965`); all refs bundled to `asset-work/git-backup.bundle`,
packs to `asset-work/packs-backup`, build inputs backed up beside them. The
animation viewer is live at https://nawaf-al-hussain.github.io/swingverse-anim-viewer/
— every procedural state (18) + the six dances captured from the engine itself
for six characters (spider, gwen, miles, miles-fn, tam, nia; 24 clips each,
scripts/anim-capture.mjs in the outer workspace + a copy in the viewer repo's
kit/), plus each pack's own baked clips discovered at runtime. Production still
serves the other agent's nine-pack union (suits live; the animated spider is
not — its scene route refuses recovery fetches, left untouched to avoid
clobbering; the superset union is one `heal` + `vite build` + deploy away).

## 2026-12-23 — the animation viewer's wrong-pose bug fixed at the source

Three layered bugs, all verified fixed: (1) the capture build's `!__CAPTURE__`
guard forced spider for every `?who=` — all six character captures were
spider's rig, replayed onto other characters' skeletons by name (the wrong
body parts the viewer showed); the guard is removed (`ed497fa`) and all five
other characters re-captured with their own rigs (24 clips each). (2) The
viewer's track-skip test misstrided the flat frame arrays (7 vs 4/3), dropping
moving bones as static — fixed, plus constant tracks now pin the engine's
offset rests (jaw, eyes, the solved hips). (3) Captured root frames (the game
player stands at y≈519, yawed ~144°) now replay as per-clip deltas on a
caproot node. Live and verified: https://nawaf-al-hussain.github.io/swingverse-anim-viewer/
