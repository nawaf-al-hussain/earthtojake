# Upstream sync log

One entry per synchronization. Newest first. Update
`docs/upstream/baseline.json` whenever the baseline moves.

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
