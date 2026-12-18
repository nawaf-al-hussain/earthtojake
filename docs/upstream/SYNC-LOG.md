# Upstream sync log

One entry per synchronization. Newest first. Update
`docs/upstream/baseline.json` whenever the baseline moves.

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
