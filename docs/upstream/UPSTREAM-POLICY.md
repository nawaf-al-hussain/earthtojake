# Upstream policy — how EarthToJake relates to swingverse

## Remote arrangement

| Remote | URL | Purpose |
| --- | --- | --- |
| `origin` | `https://github.com/nawaf-al-hussain/earthtojake.git` | EarthToJake — all work happens here. |
| `upstream` | `https://github.com/earthtojake/swingverse.git` | The original project — source of evaluated improvements only. |

Configure with `git remote add upstream https://github.com/earthtojake/swingverse.git`
if missing. Inspect existing remotes before changing anything
(`npm run agent:context` prints them).

## The baseline

The source foundation (`foundation/agent-onboarding`) sits directly on
upstream commit `61a97dc` (#112, "Count a room that cannot answer as
empty…"). Upstream commits after the baseline are **candidates**, not
obligations. The baseline is recorded in `docs/upstream/baseline.json`
(updated at every sync) so offline tooling can report it.

## Synchronization procedure

1. `git fetch upstream` and list commits after the recorded baseline.
2. For each commit: read the message and diff; identify affected subsystems.
3. Compare against EarthToJake's implementation (which may differ on
   purpose — check `docs/upstream/FEATURE-ADOPTION.md` first).
4. Identify conflicts and regression risk (tests that touch the same code).
5. Decide: **adopt / modify / defer / reject**, and record it in the
   registry and `SYNC-LOG.md`.
6. Implement selectively — cherry-pick or re-apply by hand onto a scoped
   branch; never merge `upstream/main` wholesale.
7. Run the covering tests (`docs/agents/TESTING.md`).
8. Update `baseline.json` and `SYNC-LOG.md`; push the working branch.

## Standing rules

- Never merge upstream `main` automatically.
- Never rebase or force-push shared branches during a sync; apply commits
  forward.
- If an upstream change touches a shared contract (wire format, room logic,
  movement, rendering lifecycle), treat it as a coordinated change per
  `docs/agents/PARALLEL-WORK.md`.
- A deliberate divergence is a decision, not an accident: it must appear in
  the adoption registry with a reason, or agents will keep re-litigating it.
- Upstream changes to `data/island/` require regenerating local data via
  `tools/island/` and re-running the island tests.
