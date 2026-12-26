# Upstream sync log

One entry per synchronization. Newest first. Update
`docs/upstream/baseline.json` whenever the baseline moves.

## 2026-12-26 — sync #2 — the phone-stability wave, adopted as one coordinated port

- **Upstream commits reviewed:** the twelve commits between `1b191e9b`
  and `4710588f` (2026-12-20…22) — `93bb98a6` #131 (draw the island's
  squares by reach on an iPhone or iPad), `2383d453` #132 (read flat
  fields at a face's first corner; start every page's builders with the
  page), `cc46fd82` #134 (one budget per device; the city gets what the
  card has free), `b8165f6a` #135 (count the corner a card reads a flat
  field at), `9ba869a1` #136 (tell a far wall once), `84121221` #137
  (count an iPhone or iPad on 2.2 GB; tell of a program the card will
  not link), `b3f8ac5c` #138 (one vertex layout for every device; a
  phone's High kept to the light tier's pixels), `c8cd880e` #139 (count
  a device on the memory it tells; tell which release a page was),
  `25b4acfd` #140 (give back a batch geometry's arrays the moment they
  are replaced or sent), `cbf99038` #141 (keep a batch geometry's arrays
  for the collector again), `e3b7db61` #143 (half-size sheets for a
  device short of memory, in every city), `4710588f` #144 (Times
  Square's screens and haze and the trains' windows and lights on phones
  whose compilers refused them). Also stat-reviewed, **Deferred** (not
  part of this wave): `07bde512` #145 (Multiplayer page invite in single
  player — our multiplayer page is our own) and `3760bcda` #147 (Jelly
  Games branding — not our identity).
- **Affected subsystems:** device budget (`src/budget.js`, `src/render/budget.js`,
  `src/island/reach.js`, `spare.js`), rendering lifecycle-adjacent
  (`src/render/index.js`, `open.js`, `record.js` new, `pad.js`,
  `release.js`, `trickle.js`, `wash.vert`), world/rail (`batch.js`,
  `glazing.js`, `light.js`, `slots.js` new, Times Square content),
  device counting (`src/vitals.js`, `worker/vitals.js`, `src/alive.js`),
  bootstrap (`src/main.js`, `vite.config.js`, `README.md`), sound
  (`src/sound.js`), quality/governor (`src/quality.js`, `graphics.js`),
  island builders (`island/index.js`, `worker.js`, `perf/*`, `asks.js`,
  `approach.js`). No crowd, wire or worker-API files touched
  (`worker/vitals.js` telemetry bands only; `worker/index.js` untouched).
- **Decisions:** all twelve **Adopted** (one coordinated port, per the
  owner's instruction). `src/render/index.js` is a shared contract file
  (PARALLEL-WORK level 3): the open→makeStage→build→render lifecycle
  keeps its shape — `makeStage` drops the `pads` option (the wave's one
  vertex layout makes Apple-only padding obsolete) and `graphics.pace`
  drops the `still`/`frees` options (superseded by the budget model);
  owner approval = the instruction to adopt the wave; compat story =
  upstream's own suite riding along + our full suite.
- **Implementation:** branch `upstream/phone-stability` cut from main's
  tip. Method: mechanical per-file blob-SHA walk of our `origin/main`
  against upstream `92305da→4710588f` — 49 files whose state equals some
  upstream state with only wave commits after it were forward-applied
  from the wave tip verbatim (49 files), 4 wave-created files added,
  6 files already wave-tip left untouched, and the 3 files with real
  fork divergence hand-merged: `src/main.js` (the wave's 13 hunks onto
  our multiplayer bootstrap — every `?who=`/crowd/capture hook kept),
  `vite.config.js` (`release()` + `__RELEASE__` beside our `__TEST__`),
  `README.md` (Memory + vitals paragraphs). Our own date-anchor fixes in
  `test/race.mjs`, `test/race.test.mjs`, `test/history.test.mjs` already
  implement the wave's equivalent hunks (independently landed with the
  race fixture work) — kept as ours. `src/game/routes/manhattan.js`'
  `physics` version string stays ours ('2.9', aligned with our
  `course.js`); wave-tip `island/index.js` consumes the module's other
  exports unchanged.
- **Tests run:** `npm run test:activity` → **1282/1282 pass, 0 fail** (121 s) — run on the ported tree with the wave's own suites riding in (render-record, island-flat new; device-budget/graphics/quality/vitals/sound-ahead/pad/free/keep re-pinned to the wave's model). Baseline before the port: **1275/1275** on `e242a43`; the tree this lands on (after the anim line's swallow/pike `cb4a941`) read **1279/1279**. (baseline before the
  port: **1275/1275** on `e242a43`). `vite build` → **1282/1282 pass, 0 fail** (121 s) — run on the ported tree with the wave's own suites riding in (render-record, island-flat new; device-budget/graphics/quality/vitals/sound-ahead/pad/free/keep re-pinned to the wave's model). Baseline before the port: **1275/1275** on `e242a43`; the tree this lands on (after the anim line's swallow/pike `cb4a941`) read **1279/1279**.. Covering
  suites ride in the full run (device-budget, graphics, quality,
  vitals, sound-ahead, pad, free, keep, island-*, render-record,
  island-flat, race).
- **New baseline:** unchanged — the foundation still sits on `61a97dc`
  (patches, not a merge). `baseline.json` records
  `lastKnownUpstreamHead=3760bcda`, `verifiedAt=2026-12-26`;
  `adoptedThrough` stays `92305da` (the wave advances files past it
  selectively; #145/#147 remain un-evaluated-as-adopted by design).

## 2026-12-18 — sync #1

- **Upstream commits reviewed:** `565c349` "Give back the arrays the page
  builds for its own scenery as they reach the card" (#113, 31 files,
  +338/−57) and `92305da` "Make the island's car records as they are
  needed, not all at the start" (#114, 9 files, +536/−66). `92305da` is
  still the upstream tip; after adoption the branch is content-equal to it.
- **Affected subsystems:** island/world memory release; island traffic and
  street fleet. No crowd, wire or worker files touched.
- **Decisions:** both **Adopted**. Every touched file was untouched by the
  fork since `61a97dc` (verified per file: `git diff 61a97dc HEAD` empty
  for all 40 paths); patches applied clean (plain and 3-way `--check`).
  #114 was applied as the incremental `565c349→92305da` diff after #113
  was committed — the naive `61a97dc→92305da` diff is cumulative and would
  double-apply #113.
- **Implementation:** `foundation/agent-onboarding`, commits `46c8521`
  (#113) and `105fe33` (#114), re-applied as patches with our own
  authorship and messages (upstream credited in both).
- **Tests run:** `npm run test:activity` → **1050/1050 pass** (up from
  1031: upstream's island-cell, island-landmarks-last, fleet-kerbside,
  island-kerb-bodies and extended free/fleet/island-traffic suites came
  with the patches). `node --check` over 1328 tracked sources → clean.
  `node scripts/mp_wire_test.mjs` → pass.
- **New baseline:** unchanged — the foundation still sits on `61a97dc`
  (patches, not a merge or rebase). `baseline.json` records
  `adoptedThrough: 92305da`.

## 2026-12-18 — baseline recorded (no sync performed)

- **Verified:** `upstream/main` = `92305da` (fetched live).
- **Baseline of the source foundation:** `61a97dc` (#112) — the parent of
  `deea976` on `foundation/agent-onboarding`.
- **Pending upstream commits (2):**
  - `565c349` #113 — "Give back the arrays the page builds for its own
    scenery as they reach the card" — island/landmark memory release.
    Stat-reviewed; **Not evaluated** (full diff + island tests pending).
  - `92305da` #114 — "Make the island's car records as they are needed, not
    all at the start" — traffic/fleet lazy records, ships 4 test files.
    Stat-reviewed; **Not evaluated** (full diff + fleet/traffic tests
    pending).
- **Decision:** defer both to sync #1; no multiplayer overlap expected;
  both are generic and likely adoptable.
- **Result:** baseline unchanged; `baseline.json` records
  `lastKnownUpstreamHead=92305da`, `verifiedAt=2026-12-18`.

## How to add an entry

Copy this shape:

```markdown
## YYYY-MM-DD — sync #N
- **Upstream commits reviewed:** <sha> <subject> (#N) …
- **Affected subsystems:** …
- **Decisions:** <sha> → Adopted / Modified / Deferred / Rejected — why.
- **Implementation:** branch, commits, cherry-picked or re-applied.
- **Tests run:** command → result (honest, from this session).
- **New baseline:** <sha> (baseline.json updated) or unchanged.
```
