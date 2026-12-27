# STATUS — current development state

**Updated:** 2026-12-25 · **Integration line:** `main` @ the eleventh
deploy record — the consultation's queue is landed through stage two and
**deployed** (worker `02bbc2e9`, bundle `index-COCMN6YR.js`, 107 scene
blocks; the handshake probe answers spider `3b45a4be59bab7d6-0` 200,
746,342 B — the TASM2 pack still byte-exact — and the production boot
runs clean, zero page errors, 98.8% lit). Suite **1259/1259**. The new
work, in order: the **perch takes fixed** — the shipped gargoyle planted
its hands *behind* the hips (negative arm swing) and shrugged the
shoulders into a crab; both takes re-aimed forward through the test
build's own renders (gargoyle palms planted on the surface ahead of the
shoulders, rest sitting back with the arms dropping ahead of it), the
tests re-banded with the crab guard — a negative swing fails the reach
band first (`test/perch-takes.test.mjs`; the bare-rig probe reads the
goals but the test build's renders are the ground truth, so
`scripts/verify_poses.mjs` learned `--vary` and
`src/player/performance.js` learned the `?vary=` pin for both debug
builds); the **catch's envelope split, stage two** — the shoulders load
fast and spring back first (.085–.34), the torso follows (.19–.61), the
legs trail both (.34–.98), one whip top-down
(`test/catch-trail.test.mjs` grew a catch-free twin pass so the arms
read against the same swing without a catch); the **trick gate's manner
is a setting** — Toggle (a tap flips it, as it always was) or Hold (the
gate rides B and its pad and touch buttons: open while held, closed the
moment it is let go), kept as `swing-tricks`, cycled on the pause card
between Auto cam and Vibrate, the motor untouched — controls.js answers
for the button either way (`test/trick-gate.test.mjs`,
`scripts/trick_card_check.mjs` proves the row cycles and persists).
The **race outage bisect is closed**: the failure is the driver's own
page dying mid-wait (the WebGL context loss the page reloads on, under
swiftshader — the browser was *closed*, not a hidden card), reproduced
on the clean worktree before any of this work; the race driver now
gives a section one clean re-run when its page dies, and a real
assertion failure still stands. The line behind it, deployed in the
tenth record (worker `8c7a058a`): the perch variants' first shape, the
held web-line idle, the catch's stage one, the race fixture's date bomb
(81e41a0); the zip's arrival, the trick command, the swing's timing,
the landing's takes (a14cb77); the cadence keys renamed moves and keeps
a wall run's feet live; the wall-run stride re-verified
(`scripts/verify_wallrun.mjs`); the TASM2 spider pack came home
(`scripts/restore-spider.mjs`; the eighth record, closed). Still
queued: the trick-gate Maintain behavior if it is wanted beyond
Hold/Toggle, and the catch's stage three if the whip wants a pelvis
envelope of its own.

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

## 2026-12-25 — the roster restored by rollback — 2026-12-25 — the roster restored by rollback: the stale-pack deploys owned

Deploys twelve and thirteen (`e079d8ea`, `34fcfef9`) were built in a
sandbox whose pack inputs predate the roster — the surviving
`out/pack.bin` (Dec 20) and the nine people packs, no SMU sources — so
each rebuild emitted ten scene blocks and the live site silently lost
the union's 107. The thirteenth record's "scene blocks byte-identical"
was compared against this line's own twelfth deploy — roster-less
against roster-less, circular, and wrong. **Corrected by rolling the
worker back to the union deploy** `02bbc2e9-57af-4591-bb1c-b0ef5222ae9e`
(the eleventh record's own version) at 100 % of traffic. Verified live:
the page serves the union bundle `index-COCMN6YR.js` (1,560,036 B,
content-checked: it carries the 107 scene-block slugs, the "Trick gate"
row and the stage-two whip); browser boot zero errors, 10,161
frame-pixel changes in 3 s (against 4,107 on the roster-less build),
98.5 % lit pixels. Plain GETs to `/scene/*` 404 by design — the scene
is sent only encrypted (worker/files.js) — so block liveness is proven
by the boot, not by curl.

The trick gate's live form is the union's own: the pause card's
"Trick gate" row cycles Hold/Toggle and the gate rides B — the
mp-port line's four-way switch (Auto, Hold, toggle · auto clear,
toggle · maintain, `eb7b309`) stays in the ancestry but its
`player/trickGate.js` was dropped in the union. The maintain manner
can come back as a third cycle value on the union's row. Lesson owned:
no deploy leaves this sandbox until the pack inputs match the roster
line, or the roster packs are recovered into it first.

## 2026-12-25 — the two faults named, the fix built and preflighted, deploy pending the owner token

After the fourteenth record's rollback the owner saw the TASM2 Spider-Man
"broken" and the horizontal wall run broken again. Diagnosis from the
live worker and the render, not from the records alone: the TASM2 pack
is served byte-exact and boots correctly — what is gone is the menu's
plain "Spider-Man" entry (the seventh record's redesign stood spider
down to the scene default alone; the 2026-12-22 report returned); and
the wall run draws the union's travel-paced stride because the four
formulas (`7164432`, mp-port) never joined this line (they live in
`acrobat.js`, not `motion/wallrun.js`). `task/live-restore` (fetched
`55c0710` + two) cherry-picks the four formulas onto this line and
appends Spider-Man to the roster end-wise; the pack set was recovered
from production first (105/105 + spider byte-exact — the fourteenth
record's lesson applied before building); out/edge rebuilt from the tip
(107 scene blocks, `index-BQtJgUfb.js`); 1259/1259; five local boots and
the Character panel's 108 rows verified, zero page errors. The deploy
waits on a session-fresh owner token — the command is in the fifteenth
record. mp-port keeps its line; the next union reconciles the perch
takes, the catch envelopes and the trick gate's manners.

## 2026-12-25 — the fix deployed: the two faults closed on production

The owner's token arrived and the fifteenth record's preflighted bundle
shipped unrebuilt: worker `swing`, version `b60e9127-179e-4e21-9c9e-b6c29c579a48`,
<https://swing.ghostcity-mp.workers.dev>, bundle `index-BQtJgUfb.js`
byte-exact on the served page (sha256 `232fbcc2…` re-hashed after
download). Live checks green: spider (TASM2) and roster-control probes
200 byte-exact; default boot zero errors, 23,067 frame pixels in 3 s;
the four formulas (`2.1+1.4`, `31+11`) and `id:"spider"` read from the
served copy itself. The record's new check ran too: the Character panel
driven on production (108 rows, "Spider-Man" last) and the row picked —
"Playing Spider-Man", outfit TIDE ✓, the TASM2 figure animating on the
crown at 12,418 frame pixels, zero errors (`scripts/menu_pick.mjs`, the
panel-pauses-the-world lesson in the sixteenth record). mp-port keeps
its line; the next union reconciles the perch takes, the catch
envelopes and the trick gate's manners.

## 2026-12-25 — the branches consolidated: one mainline (ADR-002)

The owner called the consolidation: the current deployment is the final
version and the multi-branch layout is retired. `main` is now the only
branch (local and origin), fast-forwarded to the deployed tip
(`8fe9e90`, tagged `release/final-2026-12-25`); every other branch —
local and remote, twelve on origin — was deleted after its tip was
tagged (`archive/*-2026-12-25`), so nothing is lost. Work parked on
`archive/mp-port-2026-12-25`: the perch handoff pair, the catch
envelopes, the trick gate's maintain manner — each returns as an
ordinary task on `main` if wanted. The recurrence causes are named in
[`docs/decisions/ADR-002-one-mainline.md`](decisions/ADR-002-one-mainline.md):
parallel lines carrying overlapping code, stale branch pointers (local
`main`/`mp-port` sat 38 commits behind the deployed line),
onboarding docs pointing agents at a different default branch, rollback
arithmetic dropping fixes, and stale build inputs. The guardrails are
written into AGENTS.md ("One mainline"), `docs/START-HERE.md`,
`docs/agents/WORKFLOW.md` and `docs/agents/PARALLEL-WORK.md`: fetch +
ff-only onto `main` at session start; one `task/<topic>` branch per
task, merged or deleted before the session ends; deploys only from
`main`'s tip after the full preflight; every deploy tagged and
recorded; any rollback re-lands what it loses.

## 2026-12-25 — the agent coordination system upgraded: mechanical enforcement

The owner asked for a coordination system for many simultaneous agents
that cannot conflict and cannot undo each other's work. The prose rules
from the consolidation are now mechanics, ported from
`archive/foundation-fresh-session-preflight-2026-12-25` (the kit that
never reached the deployed line) and adapted to the one mainline:

- **`npm run agent:preflight -- --agent <domain>`** (new script,
  `scripts/agent-preflight.mjs`): hard-fails (exit 1) a stale clone,
  unshared local commits, a diverged/rewound mainline, a dirty worktree,
  or a branch outside the `main | task/* | upstream/* | exp/*` policy;
  hard-fails (exit 2) when another LIVE session claims overlapping file
  scope in the registry, or your branch is owned by another agent;
  hard-fails (exit 3) on identity or origin failures. `--pre-land` mode
  additionally fails a branch behind `origin/main` (rebase first) or
  unpushed — rebasing is how no one's work gets undone. Fixes the
  archived kit's `fail(EXIT.ENV, int])` typo.
- **`npm run agent:fresh-session -- --agent <domain>`**: brand-new clone
  of `main` from origin, identity written, preflight inside it — a
  session cannot inherit a previous session's stale state.
- **`docs/agents/REGISTRY.md`** (rebuilt for one mainline): the live
  ledger — check-in/check-out rules, the `etj.registry/2` machine block
  with `sessions[]` (agent, branch, worktree, claimed file scope, since)
  and `lastDeploy` (bundle, full sha256, worker version). Claims expire
  after 24 h; takeover is by append. The pre-2026-12-25 registry lives at
  `archive/foundation-agent-onboarding-2026-12-25:docs/agents/REGISTRY.md`.
- **`npm run deploy:check`** (new script,
  `scripts/deploy_stale_check.mjs`): fetches production and verifies it
  serves exactly the bundle `lastDeploy` records (name + full sha256);
  any mismatch hard-stops a deploy — production changed outside the
  recorded process and must be investigated, never clobbered blind.
  `npm run deploy` chains it before building.
- **`agent:context` updated**: prints ahead/behind vs `origin/main`, the
  active registry sessions, the last deploy, and the one-mainline
  constraint (the stale "main ↔ foundation, never merge" lines are gone).
- **Docs wired**: AGENTS.md session protocol (preflight → registry
  check-in → work → `--pre-land` → land → check-out),
  `docs/agents/FRESH-SESSION.md` (ported, one-mainline incident list),
  `PARALLEL-WORK.md` (claims + rebase rule), `WORKFLOW.md` (integration
  steps + session discipline).

**Live evidence the same day**: hours after the consolidation this
sandbox's clone rewound itself to the pre-consolidation state (stale
`mp-port` checkout, tags gone) — rebuilt from origin in one command
because the mainline is always pushed. The kit now makes that state
unworkable at session start instead of something an agent works through.

## 2026-12-26 — the animation line resumed: three new takes drawn by the solvers, and the quick-wins audit resolved

The owner asked the animation line back to work — procedural animation
improvement and new animations. Two halves:

- **The audit the parity doc has been owed.**
  `LEGACY-FEATURE-PARITY.md`'s Unknowns section flagged
  `anim/quick-wins` (`65ffb02`, "fixed-step mixer, stride-calibrated
  locomotion, procedural pose layer") as unassessed and mandated an
  audit before any `src/player/` animation task. Done: verdict
  **superseded, no adoption** — the commit targets the retired
  `prototype/` layout, its fixed-step mixer guards a render-rate skew
  the foundation's mixer-free solvers (and the spider pack's
  real-second mixer) cannot have, its stride calibration is the
  foundation's gait by construction, its idle-settle and root-motion
  compensation guard bug classes that do not exist here (in-place
  packs, a solver-owned idle), and its pose-layer vocabulary (rope
  reach, dive-to-velocity, air tuck, landing sink, acceleration lean)
  all exist richer in `movement.js`/`acrobat.js`. The full reasoning is
  written into the parity doc; the line stays archived.

- **Three new takes, drawn by the solvers every character shares** —
  the procedural rig draws them for Carla, the bridge retargets them
  onto Spider-Man in every state, and the crowd renders them for
  remotes and figures, with no wire change:
  - **The plumb, the eighth swing family** (`performance.js` lines[7] +
    `emphasis`, a data-driven chooser bound, `?take=7`): a straight
    hang under the line — legs together a touch ahead of the fall,
    toes down, the free arm folded up behind the head, the chest open,
    a slow sway. Cast-only like the speed line and the lazy hang, and
    carried through `swing()`, `release()` and `plunge()` (a dive
    drawn from it keeps the vertical, folded-arm read).
  - **The reach, the fifth crest shape** (`hang.js`): laid out for the
    far line already at the crest — the free hand thrown long, the old
    hand trailing low, the legs staggered like a stride through the
    sky, lengthening on the fall. The chooser picks it through the
    existing `hangShapes` cycle.
  - **The bow, the three-point's second take** (`acrobat.js`
    `threePoint` + a take latch beside the roll's): the chest folds
    over the front thigh, the free forearm braces across it, the head
    stays low and comes up last — against the thrown-back arm the
    first take draws. Same feet, same palms, same contact either way;
    picked by the seeded variation at each stunt start (a fresh rig's
    first landing rolls too).

**Tests.** `takes.test.mjs` rides to eight families (cast-only 7 never
on the ground, determinism kept) and now walks every crest shape
through the real `draw()` for arity and finiteness. New
`three-point-takes.test.mjs`: both takes on the real rig — contact and
the deep hip held, the bow's fold and brace banded against the
thrown-back take's higher chest and out-swept hands (the seam is
measured, `scripts/probe_new_takes.mjs`), the seeded stream drawing
the same take every run. New `plumb-swing.test.mjs` (?take=7): the
hold hangs — knees under 50°, chest within 40° of vertical, feet
together — and swing, release and dive all stay finite.
`landing-takes.test.mjs` keeps its tap-palm bands on the take they
were measured against (a jump stint now spends the first seeded draw)
and reads side-agnostically, because which side taps rides the lead
foot. Full suite 1267/1267.

**Deployed the same session** (the seventeenth record): `main`'s tip
(`12e788a`) built to `index-BuGzUze9.js` (sha256 `276302f1…`) and
shipped — worker `0a59ecd4`, verified live (the page names the bundle
and the served copy is byte-exact; the spider pack 200 byte-exact; the
roster drive, the boot and the Spider-Man pick all zero errors; the
figure animating on the crown). One constraint recorded: `out/scans/`
emptied with the sandbox rewind, so the rebuild ran the JS bundling
over the standing packs and blocks — the pack/native regeneration is
owed the scans. Tagged `release/anim-takes-2026-12-26`.

**2026-12-26, the restore session.** Two threads. First, the owner's
report that the 106/107-character cast is gone: forensics in the
eighteenth record — the 2026-12-25 sandbox rewind wiped the untracked
pack binaries and scans, and the seventeenth deploy then synced the
trimmed `out/edge` to the Worker, deleting ~97 licensed scene blocks
from production (the old roster-control slug now 404s; the served
bundle maps 9 packs where `index-BQtJgUfb.js` mapped 106). No work on
`main` was reverted; the recovery runbook (rollback →
`restore-spider.mjs` → rebuild → deploy) is staged in the record and
waits on a fresh owner token, and `scripts/roster_check.mjs` now
guards the count so a pack-blind deploy fails before wrangler runs.

Second, the owner's attached animation patches, assessed: the glide
patch is already landed (`f53876e`, Dec 20 — an ancestor of `main`,
evolved since into glide-pose/glide-rehearse; nothing to apply), and
the perch handoff pair — the mp-port line's `d41ca4f`+`a28ac70`,
parked by the consolidation — landed on `main` this session
(the nineteenth record): the gargoyle's arms are now **solved** onto
the deck (two-bone IK to palm targets beside the feet), the perch is
drawn on ones, the crouch folds with the chest instead of kinking, the
stagger squares up, and the lead lean leaves the perch — while the
rest take keeps its own drawn goals and the feet keep their footing.
Tests: new `test/perch.test.mjs` (palms, breath-still, roof-follow,
ledge-drop, walk-off), `perch-takes.test.mjs` re-banded to the solved
plant (rest + footing bands unchanged, all green), full suite
**1271/1271**, browser halves `--minimal` / `--keys` / `--touch` green
(one known WebGL flake retried on `--keys`). Not deployed — the deploy
rides the roster restore (both need the owner token).

**The token arrived and both threads shipped** (2026-12-26, the
twentieth record): the eighteenth record's runbook executed end to end
— rollback to `b60e9127`, **106/106 packs recovered byte-exact** from
the rolled-back deployment's own bundle, rebuild, `roster_check` PASS
(106/106/107), boot + menu green, deployed `main`'s tip `f74668d`
(worker `99b2a9d1`, bundle `index-BSRFTgmd.js`, sha256
`ff83b0da…`) — and the whole 106-pack cast, the three takes and the
perch handoff pair are live together, verified with the sixteenth
record's checks (probe 200s, the Spider-Man pick animating on
production, zero errors). Tagged `release/roster-restore-2026-12-26`.
Still owner-only: `out/scans/` and the SU rips drop (pack/native
regeneration inputs, not deploy blockers).

**2026-12-26, the animation line resumes** (`task/anim-swan-coil`, off
the restore's tip): two new takes drawn by the solvers, no wire change,
crowd and figures inherit them with everything else.

- **The swan, the ninth swing family** (`performance.js` `lines[8]` +
  `emphasis`, `?take=8`; the fourth cast-only take beside the speed
  line, the lazy hang and the plumb): laid out on the back under the
  line — the chest arched to the sky, the legs streaming long together
  with the toes pointed, both arms swept wide and soft, the chin
  lifted; the line holds the whole fall. Carried through the held
  swing (`acrobat.js` hold case 8: a slow sway, legs trailing long,
  chest open), the release (the lay hands the body over with the legs
  still long) and the plunge (the open-chested drop, the lead leg
  kept long while the fall pitches). The `?take` pin grew up with it:
  the guard now accepts every family `0..8` (it silently rejected
  `?take=0` and everything past the plumb before — the reach and the
  new take were unpinnable), so captures can pin any family.
- **The coil, the sixth crest shape** (`hang.js` `shapes[5]`, walked by
  the existing cycle): both knees gathered up and folded, the chest
  folding over them, the near hand holding the lead knee and the far
  hand already reaching — the compact one between two lines; on the
  fall the chest lifts and the knees start to uncoil into the send.

**Measured, then banded** (`scripts/probe_new_takes.mjs --swan`, the
plumb's discipline): on the drawn rig the swan's hold reads knees max
20.9°, feet spread max .43 m, the hip→head axis 24–37° off vertical
(the arch — the plumb hangs vertical, the swan does not), elbows soft
(≤ 30°); the dive keeps the lead leg long while the fall pitches.
`test/swan-flight.test.mjs` pins `?take=8&vary=.75` and bands exactly
those reads (pin, finiteness, the hold bands, the dive's long leg);
`takes.test.mjs` walks nine families and six crest shapes.

**Tests.** Full node suite **1275/1275** (1271 + the swan's four).
Browser halves `--minimal` and `--touch` green locally; **`--keys` is
red at "The Account page: not at the right edge" — pre-existing on
`main` in this sandbox, not this branch's**: a geometry probe on a
pristine `origin/main` worktree build measured the account card
byte-identical to this branch's (x 276.07, width 437.07, height
2163.27, viewport 720, no scrollbar — the card sits 6.85 px from the
edge where the test wants 14.4±4). This sandbox's Chromium build
(chromium-1200) renders the card ~7.5 px wider than the previous
sandbox's, where the keys half last ran green. Handed to the menu/UI
domain with the numbers; not fixed here (outside the anim claim).

**Not deployed** — the landing rides the next owner-token deploy.


**2026-12-26, the animation line stacks another round** (`task/anim-swallow-pike`,
off the swan/coil tip): two more takes drawn by the solvers, no wire
change, crowd and figures inherit them with everything else — and this
round shipped the same day, on the owner's token.

- **The swallow, the tenth swing family** (`performance.js` `lines[9]` +
  `emphasis`, `?take=9`; the fifth cast-only take beside the speed
  line, the lazy hang, the plumb and the swan): laid out **face-down**
  under the line — the front-arch counterpart the swan's back arch has
  lacked. The chest presses forward into a hollow, both arms throw out
  ahead like wings with the elbows soft, the legs stream long together
  behind with the toes pointed. Carried through the held swing
  (`acrobat.js` hold case 9: a slow sway, the body lying 18–31° off
  vertical, the wing hand +0.14–0.19 m ahead of its shoulder — the read
  that separates the two arches, since the swan's hands trail behind),
  the release and the plunge (the lead leg kept long while the fall
  pitches).
- **The pike, the seventh crest shape** (`hang.js` `shapes[6]`, walked
  by the existing cycle): folded at the hips at the crest — the legs
  long and together ahead with the toes pointed, the chest folding down
  over them, the near hand swept back long behind, the far hand already
  down the shins; on the fall the chest lifts out of the fold and the
  reach is already forward when the send takes it up for the line.
- **The mechanism tests stop riding the seeded chooser.** The tenth
  family's weight reshuffled the shared draw stream and six tests broke
  that had been passing on whatever style the stream happened to hand
  them: `catch-trail`, `line-idle` and `swing-polish` are pinned to
  `?take=1` (the fast low pendulum — the style the pristine stream drew
  them, verified by instrumenting the chooser), so every future family
  joins without touching them. The `?take` pin guard accepts every
  family `0..9`.

**Measured, then banded** (`scripts/probe_new_takes.mjs --swallow`): on
the drawn rig the swallow's hold reads knees max 20°, feet spread max
.39 m, elbows max 16°, the wing hand ahead of its shoulder through the
whole hold, the hip→head axis 18–31° off vertical; the dive keeps the
lead leg long. `test/swallow-flight.test.mjs` pins `?take=9&vary=.75`
and bands exactly those reads; `takes.test.mjs` walks ten families and
seven crest shapes.

**Tests.** Full node suite **1279/1279** (1275 + the swallow's four),
run twice on the landed tip. Browser halves `--minimal` and `--touch`
green; `--keys` environmentally red in this sandbox as the swan session
recorded (see the registry checkout row for this day's three runs —
the whole desktop portion passed twice before the sandbox died
silently at the Account page).

**Deployed** (2026-12-26, the twenty-first record): the swallow, the
pike, **and the swan/coil round that had been waiting on this token**
— worker `e64abe64`, bundle `index-b_4NJ6kJ.js`, the whole 106-pack
cast live, boot/menu/pick verified on production, zero errors. The
deploy's own story: the workspace's packs were lost to the session
recycle again (9 left standing) and the roster guard FAILed the first
build exactly as designed; 106/106 re-recovered from the live
deployment's own bundle (no rollback needed this time), and
`roster_check.mjs` was fixed to read the served client instead of the
worker entry. Tagged `release/anim-swan-pike-2026-12-26`. Still
owner-only: `out/scans/` and the SU rips drop.

## 2026-12-26 — the phone-stability wave adopted from upstream (sync #2)

The owner asked for upstream's phone-stability wave as one coordinated
port, and it landed as `upstream/phone-stability` on `main` (`120b42c` (phase 1) + `b8453c6` (phase 2) on `upstream/phone-stability`, stacked on `cb4a941`+`50cbd1a` by merge):
twelve upstream commits (`93bb98a6..4710588f`, #131–#144) that give every
device one budget instead of a class table, read the graphics card's
actual holdings to size the city's room, put every device on one vertex
layout, hand batch-geometry arrays back the moment they are replaced,
send a device short of memory its painted sheets at half size in every
city, draw Times Square's screens and haze and the trains' windows and
lights also on phones whose compilers refused the old programs, and
report a program the card will not link as an error instead of a blank.
Method: a mechanical per-file blob-SHA walk chose 49 files forward-applied
verbatim from the wave tip, 4 files added, 6 already current, 3
hand-merged (`src/main.js` keeps every multiplayer hook — `?who=`, the
crowd stand-in, the capture rig; `vite.config.js`; `README.md`); our own
date-anchor fixes in the race/history fixtures stayed as ours. Full suite
green (1282/1282); no deploy — rides the next owner-token deploy. Decisions
recorded per commit in `docs/upstream/FEATURE-ADOPTION.md`, entry in
`docs/upstream/SYNC-LOG.md` (sync #2).

## 2026-12-26 — the animation line stacks the helix and the needle

The owner's word again — keep stacking animation work — and the token
here, so the round lands and deploys the same day, carrying the
phone-stability wave and the weight surgery to production with it
(`task/anim-helix-needle`, off main's tip `23f17dd`). Two more takes
drawn by the solvers, no wire change, crowd and figures inherit them
with everything else.

- **The helix, the eleventh swing family** (`performance.js` `lines[10]`
  + `emphasis`, `?take=10`; the sixth cast-only take beside the speed
  line, the lazy hang, the plumb, the swan and the swallow): a
  quarter-turn wound about the line — the chest yawed round toward the
  old hand with the hips countering, the head looking back over the lead
  shoulder, the free arm crossing up the line ahead with the elbow
  folded, the other resting low behind the hip, the legs staggered one
  ahead of the other with a soft bend — the wound one between the still
  arches. Carried through the held swing (`acrobat.js` hold case 10: a
  slow sway through the wind, twist 40+5°tail, the fold holding), the
  release (the stagger rides out of the wind-up) and the dive (the
  unwind: the lead leg reaches long while the trail leg keeps its bend).
- **The needle, the eighth crest shape** (`hang.js` `shapes[7]`, walked
  by the existing cycle): one clean line pointed at the far anchor at
  the crest — both arms thrown ahead together with the elbows nearly
  straight, the legs long and together streaming behind with the toes
  pointed, the body laid into the course; on the fall the chin lifts,
  the near hand rises early to send and the far hand is already on its
  way up for the line.
- **The `?take` pin guard accepts every family `0..10`**; the dive
  chooser walks the eleventh weight.

**Measured, then banded** (`scripts/probe_new_takes.mjs --helix`, the
plumb's discipline): on the drawn rig the helix's hold reads knees max
38.5°, the fore-aft foot stagger never closing (0.21-0.29 m — the read
the two arches never show, their legs streaming together), the shoulders
wound out of alignment (≥0.13 m apart along the course), one elbow
holding its fold (max 42.7°) while the other hangs near straight
(min 6.4°), the chest near upright at 22-25° off vertical (the plumb
hangs at 4°, the arches lie at 18-37°), feet spread ≤0.61 m. The dive
keeps the lead leg long. `test/helix-flight.test.mjs` pins
`?take=10&vary=.75` and bands exactly those reads; `takes.test.mjs`
walks eleven families and eight crest shapes.

**Tests.** Full node suite **1286/1286** (1282 + the helix's four) —
the swallow round's mechanism-test pins held; the eleventh family's
weight reshuffled nothing that was still riding the seeded stream.
Browser halves `--minimal` and `--touch` green locally; `--keys` not
re-run this session — environmentally red in this sandbox as recorded
twice (the swan and swallow check-outs: chromium-1200 renders the
account card ~7.5 px wider, the whole desktop portion passes first),
still handed to the menu/UI domain.

**Deployed** (2026-12-26, the twenty-second through twenty-fourth
records): a three-way deploy race on the owner's token, every step
byte-verified. The helix session deployed `main`'s tip `82cbf41` as v77
`bd9e4e2f` (the helix, the needle, the wave and the surgically
regenerated alexross); the upstream wave session's v78 `13bb21a7` ran
past a FAILED gate and re-landed a pre-helix tree, was caught by the
byte-exact rule and re-landed over as v79 `60843075`; the upstream
corrective v80 `f92f6a5f` then superseded both from the same tree —
helix and wave live, but rebuilt over the pre-surgery recovered packs.
The twenty-fourth record closed the gap: the **union deploy** worker
`9d13396f`, bundle `index-Ca_khX8J.js` byte-exact on the CDN (sha256
`2be69413…`, the eleventh dive weight verified present in the served
bytes) with the **surgered alexross pack live** — re-recovering from
the deployment's own bundle returns alexross at `55fb2757…`
(128,086 B), the waist re-own's worst swing edge x4.00 — the whole
106-pack cast, boot/menu/pick all zero errors. Tagged
`release/anim-helix-needle-2026-12-26`. Still owner-only: `out/scans/`
and the SU rips (the native builders themselves run — the `extracted/`
sources survived the rewinds).

## 2026-12-26 — the .obj lane gives up: Alex Ross and both Miles Morales models retired from the roster

The owner's verdict on the pose-suite screenshots: the models look broken,
and no further attempt is wanted — "we have tried so many times to make
.obj work, but it never will. So give up." Three characters left the game:
**`alexross`** (Alex Ross), **`miles`** (Miles Morales) and **`miles-fn`**
(Miles (Fortnite)). What stays: the 97 Spider-Man Unlimited packs, the
swingverse originals (rook, tam, nia, kai), Spider-Gwen, Ghost Spider,
Iron Spider and the TASM2 Spider-Man.

The record of the realization and every measured finding is
`docs/NATIVE-MODELS.md` §10: skeleton innocent (§5), rigid repose
innocent, geodesic bleed across 0.7 mm contact slivers the mechanism,
weight surgery one half confirmed one refuted and neither decisive, the
bind clean, the mesh guilty — and the cure (sliver separation or the
lost BoneDry generator's coherent-field rebind) worth more than the two
characters. The builders, audits and forensics stay in the tree so every
stamped number remains reproducible; only the models leave.

Mechanics: the three roster entries, look slots and wire ids removed
(the menu 108 → 105 rows; `?who=miles`/`alexross` fall back to
Spider-Man through the loader's `__PEOPLE__` check), the three packs
deleted from `out/people` (the bundle 106 → 103 packs, 104 blocks), the
build chain's steps for them removed, and the roster guard's floor moved
with the cast (`roster_check.mjs` `--min 103`, deliberately still hard).
Verified this session: node tests green (58/58 on the roster-affected
files), edge build `index-DkgmET3d.js` over the standing packs, roster
check **PASS 103/103/104**, the served bundle carries zero references to
the retired ids, local boot + Character panel driven live — **105 rows,
Spider-Man present, zero errors** — and a kept native (Spider-Gwen)
picked and animating (11,587 px / 3 s, zero errors). No deploy — the
owner's freeze holds; the retirement rides the next owner-token deploy.
## 2026-12-26 — every printed effect gets a switch: the Print page of the pause menu

The owner asked for the printed visual effects — the plate slip, the ghost
doubling, the figure's airborne ink among them — to be toggleable from the
menu/settings. The print already had one gain per effect (`render/look.js`'s
table: ink, plates, ghost, screen, hatch, rim, glass, rooms, glow,
flourish, and the two the level presets hold back, group and layers); what
it lacked was a way for a player to reach them. The pause menu grows a
seventh tile, **Print** (`game/input/print.js`, the controlsPanel pattern):
one switch per effect, "All on" and "All off" over them, each switch kept
in this browser (`swing-print` in localStorage, the sense.js pattern —
junk in a kept record reads back as the defaults, unknown names drop,
values become plain booleans).

Three marks had no gain to switch, so they gained one: the **grain** and
the **vignette** (baked into `finish.frag`'s printed pass, now scaled by
`extra.y`/`extra.z`) and the **figure's airborne ink** — the whole
`player/edge.js` treatment (the pose gathered into an ink mass at speed,
the night hold that darkens the figure after dusk, the sunward streak and
offset blue return, the foil accents), gated by `extra.w` from `look.js`'s
tick. The state reaches the gains through a new `look.stock()`: the menu
hands the whole switch state over, and every level change — a Graphics
cycle, a shed scale on a slow machine — re-applies it after the preset
lands, so no preset can turn a switch back on and no switch can raise a
mark above its level's own strength. With every switch on, the picture is
byte-for-byte the shipped one; the bare tier still sheds grain, vignette
and figure ink first, as the print always has.

Verified: `test:activity` 1301/1301 (one first-run flake in
`test/free.test.mjs`, the recorded environmental memory-accounting assert,
green on the repeat run — the same flake the bind-normalize landing
sampled); the browser halves `--minimal` and `--touch` green locally
(SHA-256 `7c2f1e44…`, both halves' zero-error asserts passed); and a live
drive of the page itself — tile opens it, the eighteen controls all
present, a flip lands in storage at once and survives a reload, All off /
All on round-trips, zero page errors (`scripts/print_drive.mjs` outside
the repo, screenshots held by the owner's report). No deploy — the
owner's freeze holds; the landing rides the next owner-token deploy.


## 2026-12-26 — the animation line stacks the sail and the hammock (the twelfth swing family round)

The owner's word — the twelfth swing family round — with the other
agents' lines reviewed first, against main's tip `9b3e7ae` (`task/
anim-sail-hammock`): the bind-normalize system clean (the invariant
documented, the IBM rebuilt, the per-pack pelvis guarded in
`movement.js`, 6 unit tests incl. idempotency), the retirement clean
(roster, look, wire, build chain and guard floor all moved together,
builders and forensics kept, zero retired ids in the served bundle —
and the workspace's stale pre-retirement pack copies re-cleaned, the
cast re-recovered **103/103** byte-exact from live), the three landed
rounds structurally sound (the mechanism tests pinned to `?take=1` so
no future family's weight reshuffles them), the wave's `movement.js`
line coherent with the bind work — full node suite **1292/1292** on the
tip before the round touched anything. One harmless finding recorded:
the swan and helix rows carry a dead 6th torso value `freeFlight` never
consumes; the sail keeps the honest 5-value row.

- **The sail, the twelfth swing family** (`performance.js` `lines[11]`
  + `emphasis`, `?take=11`; the seventh cast-only take beside the speed
  line, the lazy hang, the plumb, the swan, the swallow and the helix):
  rolled square to the course — the side arch the two face-up arches
  have lacked. The chest wound flat with the hips following round after
  it, the shoulders stacked one over the other, the free arm pressed low
  along the body, the legs streaming long together behind with the toes
  pointed; the dive holds the roll a touch longer while one leg stays
  long.
- **The hammock, the ninth crest shape** (`hang.js` `shapes[8]`): laid
  back into the air at the crest — the chest open to the sky behind the
  course, both hands up along the old line's direction like holding its
  edge, the knees softly drawn one above the other, the chin lifted
  back; on the fall the body opens out of the hammock, the legs
  lengthen into the send and the far hand is already reaching.

**Measured, then banded** (`scripts/probe_new_takes.mjs --sail`, the
plumb's discipline): on the drawn rig the sail's hold reads the
shoulders stacked **0.17-0.18 m** vertically in the world frame — the
read the face-up arches never show (they lie square, their shoulders
splitting along the course) and the wound helix never shows either (its
split rides fore-aft at ≥0.13 m); the legs keep together fore-aft
(stagger never opens past 0.16 m — the anti-helix read, the helix never
closing below 0.21 m); the knees stay soft (max 23.8°); the chest lays
like the arches (24-31° off vertical, between the swallow's 18-31 and
the swan's 24-37); both elbows hang near straight (max 21.1°); feet
spread ≤0.40 m. The dive keeps one leg reaching long.
`test/sail-flight.test.mjs` pins `?take=11&vary=.75` and bands exactly
those reads; `takes.test.mjs` walks twelve families and nine crest
shapes; the `?take` pin guard accepts every family `0..11` and the dive
chooser walks the twelfth weight (.8).

**Tests.** Full node suite **1306/1306** on the landed tree (the print
gate's 1302 + the sail's four; one first-run red was the recorded
`test/free.test.mjs` environmental flake, green on repeat) — the
twelfth family's weight reshuffled nothing that was still riding the
seeded stream. Browser halves `--minimal` and `--touch` green locally;
`--keys` red at "The Account page: not at the right edge" — the same
pre-existing environmental failure recorded twice, with byte-identical
card geometry on this build too (x 276.07, width 437.07, height
2163.27 — the whole desktop portion passes first).

**Deployed** (2026-12-26, the twenty-seventh record): the branch
rebased twice over the concurrent foot-fix and print-toggles landings
(both ledgers kept whole), landed on main as a fast-forward `3dc8081`,
and deployed from the tip on the owner's token — worker
`c1a9241d-1635-402b-ba50-71e097e14ae6`, bundle `index-KUjmN0Qg.js`
(1,570,164 B, sha256 `4595ad1b…`) byte-exact on production, every
union marker in the served bytes. The build re-bundled over the
standing 103-pack cast (`out/scans/` still owner-only), the roster gate
PASS 103/103/104 before wrangler ran; live: boot 81,492 px / 3 s zero
errors, the menu's 105 rows with the new Print tile, Spider-Gwen picked
and animating (80,897 px / 3 s), the kept spider pack 200 and all four
retired blocks 404 through the real handshake. The print toggles ride
along; the sail and the hammock are live.

## 2026-12-27 — the animation line stacks the compass and the scroll (the thirteenth swing family round)

The owner's word — the thirteenth swing family round — with the other
agents' work reviewed first against the tip (the retirement's guard
floor at 103 with zero retired ids re-verified, the bind-normalize
system and the foot fix carrying their tests, the print toggles landed
with page, store and suite, the twelfth round's sail and hammock
deployed and live — and, landing mid-round, Claude's ten-commit
animation patch series with its `swingstyle.js` accents layer, whose
`SHARE` table leaves any unlisted family alone — the compass enters
unlisted and untouched). The round rebased twice over concurrent
landings (the deploy session's check-in `8ba7655`, then the whole
patch-series union `04fbd1e`); both ledgers kept whole.

- **The compass, the thirteenth swing family** (`performance.js`
  `lines[12]` + `emphasis`, `?take=12`; the eighth cast-only take): the
  legs split wide to both sides from the hips — the sideways spread no
  flight family holds. The two straight lines draw about the hips'
  hinge with the knees near straight and the toes pointed; the chest
  lays square to the course like the face-up arches — no roll and no
  wound twist — and both arms press low along the body. The dive keeps
  the split: a compass flag in acrobat.js's plunge (beside the plumb's
  and the swan's) holds the legs' open through the steep fall, and the
  freeFlight fall fold keeps the leading knee long for the family.
- **The scroll, the tenth crest shape** (`hang.js` `shapes[9]`): wound
  a quarter-turn about the old line's axis at the crest — the twist the
  crest has never held. The chest yawed round toward the old hand with
  the hips countering, the near hand thrown across up the old line with
  the elbow folded, the far hand resting low behind the hip, the head
  looking back over the lead shoulder; on the fall the wound body
  unwinds square into the send and the far hand reaches for the line.

**Measured, then banded** (`scripts/probe_new_takes.mjs --compass`, the
plumb's discipline): on the drawn rig the compass's hold opens the feet
to **1.48-1.52 m** apart — no other family's hold passes 0.61 m (the
helix's stagger is the widest) — while the legs stream together
fore-aft (stagger never past 0.13 m — the anti-helix read, the helix
never closing below 0.21 m) and the body lies square: the shoulders
never stack (0.12 m max — the anti-sail read, the sail never closing
below 0.17 m) and never wound fore-aft (0.02 m max — the helix's wound
split rides at ≥0.13 m). The knees stay near straight (max 20.8°), both
elbows press low and long (max 18.3°), the chest lays like the arches
(17-27° off vertical). The plunge holds the split wide into the steep
fall (spread ≥1.22 m, stagger ≤0.10 m through the plunge) before the
universal descent takes the long fall.
`test/compass-flight.test.mjs` pins `?take=12&vary=.75` and bands
exactly those reads; `takes.test.mjs` walks thirteen families and ten
crest shapes; the `?take` pin guard accepts every family `0..12` and
the dive chooser walks the thirteenth weight (.85).

**Found and fixed en route** (the round's claim covers `test/`): the
print toggles' landing co-evolved `test/menu.test.mjs` for the seventh
tile but left the browser `--keys` half's own Account-page lists at six
tiles — the first `--keys` run over a post-print tree failed there.
Seven tiles now, Print between Controls and Restart; the half then
passed whole.

**Tests.** Full node suite **1321/1321** on the rebased tree (the
union's baseline + the compass's five). One transient red on the way:
`test/free.test.mjs`'s allocation-accounting assertion failed four
runs in a row mid-session — including three on a pristine `origin/main`
worktree with none of this line's commits in it — and then passed with
the rest of the suite; the sandbox's array-buffer accounting under
session memory pressure, not the tree's. Browser halves on the rebased
tree: `--minimal` and `--touch` green; `--keys` red once at the recorded
environmental mode (a pace wait timing out with the page back at the
boot menu — the sandbox's chromium-1200) and green on the clean re-run,
the whole desktop portion passing.

**Deployed** (2026-12-27, the thirtieth record): the branch landed as a
fast-forward `9f65747..a57501e` and deployed from the tip on the owner's
token — worker `c1e51b8a-029c-4332-b7f1-906a3f3a397d`, bundle
`index-D9cIAJUY.js` (1,576,902 B, sha256 `397ee292…`) byte-exact on
production, every union marker in the served bytes (the thirteenth
chooser weight, the compass row, the scroll row, the plunge's compass
flag), zero retired ids, the `PLAY_ORIGIN` reporting guards unfolded.
The build's first pass mapped 106 packs — the three retired models
turned out to be stale workspace leftovers the pack recovery doesn't
overwrite; re-cleaned per the twelfth round's precedent and re-built to
roster **PASS 103/103/104** (the exact-count hardening for
`roster_check.mjs` noted for the owning domain). Live: boot into
Manhattan — this run's spawn, where the preflight's `'city'`-text wait
never matches, so the verification reads the HUD — **19,436 px / 3 s**
zero errors, the pause menu's seven tiles with the Print tile, the
Account page's **105 rows ending in `spider`**, the figure animating
**18,013 px / 3 s**, zero errors through the drive. The compass and the
scroll are live.

## 2026-12-27 — the animation line stacks the kite and the drop (the fourteenth swing family round)

The owner's word — the fourteenth swing family round, and a review of
the dive animation first. The repo was already at the tip the line last
landed (`232f5ea`, the run-carriage deploy) with `sessions: []` — no
live agent work to review beyond the thirty-third record's own A/B, so
the round's review budget went into the dive system itself.

**The dive, reviewed** (read-only — no tree change): the two falls the
owner asked about are real and distinct. The passive fall — a release,
a ledge, a jump's long drop — rides `freeFlight`'s family pose into the
universal descent take (`descent.js`: fifteen keyframes over ~6.2
seconds of fall, the shoulder-slip roll entry, a steep headfirst entry
past 35 m/s, the mid-fall whole turn when the clearance allows it, the
streamline, the speed-reactive face). A **Q press** (`KeyQ:'dive'`) is a
different machine: every fresh tap redraws the family out of the
thirteen weights (`choose([1,1,1.5,1,1,1,.8,.7,1,.9,.85,.8,.85])`,
never the same one twice), keys the plunge overlay off
`action.dive ? .35+.65*fast : smooth(-17,-34,-v.y)` so a dive commits
faster than an earned fall, stacks the spear over it at 26→42 m/s (three
arm takes: laid back, spread like a swallow, one fist leading), opens
the descent's room gate wider (75 vs 51 clearance) and enters it
already headfirst at clock 1.14, and folds the web wings for the dive.
Compared with the older dives: the series gave each family its own dive
flavor — the swan's gathered knees, the swallow's deeper lay, the
helix's unwind, the sail's held roll, all living in the families' own B
poses and all pinned by their flight tests through real dive phases —
while the plumb, the swan and the compass carry their dive signatures
as `plunge()` flags (the compass's added in the thirteenth round, its
split held wide into the steep fall). Found and recorded, not changed:
the swallow, the helix and the sail carry no `plunge()` flag — their
dive character rides the family B pose under the generic overlay and
their pinned bands hold, but at full dive saturation the generic
arms/lean partially cover their signature reads (the compass flag is
the fix pattern if the owner ever wants it).

- **The kite, the fourteenth swing family** (`performance.js`
  `lines[13]`, the ninth cast-only take, `acrobat.js` hold case 13):
  the free arm raised wide off the shoulder line — **the one hold that
  lifts the free wrist clear above it**. The round's first sketch (a
  level T, "the arms' sideways spread") was measured against the whole
  cast and found crowded — every family's free wrist sits within a
  narrow lateral band, and the swallow's level wing already rides it —
  so the survey (`probe_new_takes.mjs --pin0`…`--pin13`, the free wrist
  identified as the wrist farther from the anchor, read in the body's
  own shoulder-line frame) moved the exclusive read to the elevation:
  **29.5-29.9° through the sway against the turning family's 24.1°
  ceiling** — the 5.4° margin the test pins at 27°. The elbows near
  straight (9.9° max, the straightest of the cast with the speed
  line), the chest square face-down — no roll (stack .09 against the
  sail's .17 floor) and no wound twist (.01 against the helix's .13
  floor) — the legs streaming long together behind (spread .38 max,
  the compass owns the split), knees near straight (19.8°), the chest
  laying 14-25° like the arches. Carried through the held swing (a
  slow sway) and through the plunge: a **kite flag beside the plumb's,
  the swan's and the compass's** holds the wide line into the steep
  fall (hands 1.30-1.33 through the early window, the lead knee long,
  the body laying deeper) before the universal descent takes the long
  fall. The flag's deltas were tuned empirically — the first draft
  narrowed the dive span; the arm vocabulary was calibrated off the
  rig (in the hold's chest frame `open` reads as elevation + ~25°, and
  the spear's +166 lift is the precedent for the scale that works).
- **The drop, the eleventh crest shape** (`hang.js` `shapes[10]`): the
  compose before the fall — both hands up along the old line's
  direction, the body gathered straight down under them, the chest
  square with no wound twist, the legs hanging together with soft
  knees and the toes pointed, the chin already down the fall; on the
  descent the chest squares into the send, the near hand rises early
  for the next line and the far hand follows, the legs staying under
  the hips.
- The `?take` pin guard accepts every family `0..13`; the dive chooser
  walks the fourteenth weight (.85); the freeFlight fall fold keeps the
  leading knee long for the family alongside the compass's guard.
`test/kite-flight.test.mjs` pins `?take=13&vary=.75` and bands exactly
those reads (five tests: the pin, the finite walk, the raised wing,
the square body, the plunge); `takes.test.mjs` walks fourteen families
and eleven crest shapes. Two honest notes: the air between lines is
owned by the coast arc's follow-through — every family's air wrist
span converges to 1.23-1.30 and no family band is pinned there (the
compass made the same choice); the first capture run used the
pre-tuning spread and is superseded by `out/replay/round14-kite-final`.

**Tests.** Full node suite **1331/1331** (the landed baseline's 1325
plus this round's five, zero failures, the recorded `free.test.mjs`
flake quiet this run). Browser halves on the same build SHA `6a75f50e`:
`--minimal`, `--keys` and `--touch` all green.
