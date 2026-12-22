# Agent registry — live coordination log

The static rules live in AGENTS.md and docs/agents/PARALLEL-WORK.md; they
say HOW to work. This file is the live ledger: WHO is working on WHAT right
now, on which branch, and WHAT is deployed where. It exists so agents
working in parallel never undo each other — in git or on the live Worker.
Check in here before your first commit; it takes one minute and it is the
cheapest conflict insurance this repo has.

## Rules

1. **Check in at session start** — append your entry at the END of the
   Ledger section below (template included) before or with your first
   commit.
2. **Check out when done** — append a close-out line under your entry:
   merged / parked / abandoned + final head SHA. Never delete or rewrite
   an existing entry; corrections are new lines.
3. **Every deploy to the shared Worker (swing.ghostcity-mp.workers.dev) is
   logged here** at deploy time — branch, commit SHA, what changed, who.
   Deploys are last-writer-wins; an unlogged deploy may be treated as
   unauthorized and redeployed over.
4. **Deploy only from `main`** (or with the owner's explicit approval,
   logged here). Verify WIP locally — `npm run build && npm run preview`
   serves the game through a local Worker — never by deploying a WIP
   branch to swing.
5. **Scope conflict** (two agents, same file or subsystem): stop, record
   it here, renegotiate per PARALLEL-WORK.md; the owner arbitrates.
6. **Credentials never travel through chat, issues, commits, or logs.**
   Deploy credentials move out-of-band (wrangler login on the owner's
   machine, CI secrets, or a deploy run by the owner directly). A
   credential that surfaced in the open is revoked and rotated at once.
7. Append conflicts are trivial on purpose: if two entries land on the
   same lines, keep both — newest last.

## Check-in template

```
Agent:  <domain: spidey / mp / anim / verify / <new>>
Branch: <name @ short-sha>
Scope:  <paths / subsystems you will touch>
Tests:  <commands you will run>
Deploys planned: <target(s) or "none">
ETA:    <one line>
```

## Branch map — updated 2026-12-23

| Branch | Head | Status |
| --- | --- | --- |
| `main` | `afad74a` | **Integration target.** Foundation absorbed (`d7b0c3b`), then the native-cast line: miles-fn rig repairs, the roster repaired to the full pack union (`0d50036`), the ASM2 spider locomotion bake (`df0ddbf`), the three Gwen suit packs recovered (`96f42d9`), the stale-agent rewind diagnosed (`afad74a`). The tree `npm run deploy` publishes. Pending: the union merge PR (`task/union-reconcile`). |
| `foundation/agent-onboarding` | `2f6894f` | **Active.** Default onboarding branch per AGENTS.md; carries the coordination kit (registry, branch map, deploy rules — `2f6894f`) and the verify agent's deployment-verification rows. The kit landed on `main` with the union PR, closing the parity gap. |
| `task/spidey-mode` | `dbdff7f` | Dormant — merged into `foundation/agent-onboarding` via PR #2 (SpiderFuser character on the ported swing engine, Phase 3c). The spidey mode itself was later removed from the live line **by owner order** (2026-12-22 ledger correction) — the branch stays as the record. |
| `feature/character-animation-system` | `e948210` | Merged into `main` directly (`b0ca4458`, outside the PR). PR #1 (this branch → `foundation/agent-onboarding`) is still open on a stale base — owner to decide: merge for foundation parity, or close and track parity through the migration audit. |
| `best` | `e899ba4` | Dormant — its multiplayer panel work reached `main` with the foundation line (START-HERE recorded foundation ≡ `best` at that time). Tip predates PR #2. |
| `mp-port` | `25d6da6` | **Active (upstream sync).** Wall run, styled leaps and the corkscrew shipped from this line (`93b1d1e`, live at `1d5b8446`) but that deploy's build tree held only six packs and clobbered the native cast roster — repaired on `task/native-variants` (`1569586`). The reconciled tree redeployed at 12:19 (`8ed11713`). |
| `task/native-variants` | `e031e32` | **Active.** Native people packs: the mesh-node quantization reconstruction fix (`4dc074c`), the alexross bone-heat weights rewrite (`5a2f18d`, `37d1e07`) superseding the rival BoneDry attempt for alexross, the miles BoneDry geodesic binding kept (`dc20c46`), the spidey removal (`3e1138d9`), deploy records. **Merged into `main` by the union PR** — the line's remaining role is its standalone deployment record. |
| `task/spidey-engine` | `5c0570b` | **Active.** Standalone SpiderFuser engine + bake v3 tooling (`5cd514c`, `5c0570b`). Flag: both commits carry a non-owner committer identity (`Z User <z@container>`, sandbox default) — violates the identity rule in AGENTS.md; owner to decide on a rebase before integration. |
| `anim/quick-wins` | `65ffb02` | Superseded by `anim/quick-wins-rebased` — kept as the record, do not reuse. |
| `anim/quick-wins-rebased` | `17377ca` | **Active (anim agent).** Tier 1 animation work rebased onto current `main` (fixed-step mixer, stride locomotion, pose layer) — open as **PR #3** against `main`; its content already reached the native line via `143724c` and now rides the union merge. |
| `task/union-reconcile` | `1f77a8a` | **Active (anim agent).** The union merge of `task/native-variants` into `main` (spidey removal lands, full cast, wall run, glide, fixes) + this registry — open as **PR #4** against `main`. |

## Deployment ledger — swing.ghostcity-mp.workers.dev

| When (UTC) | From | What |
| --- | --- | --- |
| 2026-12-18 ~13:19 | `bc89cc41` | Game live on the Worker; Carla, Tam, Nia verified rendering. |
| 2026-12-19→20 (unlogged) | tree at or past `6a6237c`-era code (the live bundle carries the spider-native runtime marker; the earlier "2026-12-18 deploy" attribution was corrected by the `b86568e1` fingerprint) | Spider-Man-native build live. Provenance unlogged because this ledger did not exist yet — exactly the gap it closes. |
| 2026-12-20 ~18:33 | `d2205e37` (main) | Boot-crash fix live: wrangler `e4e7caee` serves `index-HKDhJu-v` from `d7b0c3b`; both modes boot to dawn=ready with zero page errors. (Backfilled 2026-12-22 from the commit message — predates this ledger.) |
| 2026-12-21→22 | main line (`cf4697b`, `eff38ae`, `81fd78f`) | Four-pack deploy verified in production (`f0d1111f`); stale Miles entry fixed and Spider-Man + the three suit packs reach the select menu; the recovered CDN set hash-verified. Records live in the `docs — deployments:` commits. (Backfilled from commit messages.) |
| 2026-12-22 ~09:27 | `1d5b8446` (from `mp-port` `93b1d1e`) | Wall run, styled leaps and the corkscrew live — but the deploy tree's `out/people` held only six packs, dropping ghost/iron/alexross from the roster (the production clobber race). Repaired on `task/native-variants` `1569586`; the next deploy rides the nine-pack union. (Backfilled from the merge commit message.) |
| 2026-12-22 12:19 | `8ed11713` (from `mp-port` `25d6da6`) | The reconciled tree redeployed. (Backfilled from the lane's ledger.) |
| 2026-12-22 12:25 | `674137f7` (from `task/native-variants` `56abbb0`) | The alexross weights rewrite merged into the reconstruction fix; nine-pack roster restored. (Backfilled from the lane's ledger.) |
| 2026-12-22 ~12:44 | `index-SKxD4zr4` (from `main` `96f42d9`) | The `main`-line union deploy — **currently live**. Built from a tree that never merged the native-variants line, so production regressed vs 12:25: spidey mode re-shipped (never removed on `main`), wall run, glide family, deformation fix and weights rewrite absent. Evidence chain: `deploy-race-forensics-2026-12-22.md`. Fix: the union merge PR (`task/union-reconcile` → `main`); redeploy from `main` after it lands. |

**Correction (2026-12-23):** the owner-ordered spidey removal lives on `task/native-variants` @ `3e1138d9` (2026-12-21 18:10 UTC) — `main` carried the engine until the union merge landed it, which is why every `main` deploy re-shipped it. No revert exists anywhere; the regression was deployment-side (last-writer-wins), not a code rollback. The `spider` roster entry is the ASM2 native skin pack (`df0ddbf`), not spidey mode — it stays.

Deploy auth note: the 2026-12-19 dry-run (`285d467a`) shows deploys are
blocked on a valid owner Cloudflare credential. That makes the owner (or a
properly scoped CI secret) the deploy bottleneck by design — see rule 6;
do not improvise with tokens pasted into chat.

## Ledger

### 2026-12-20 — coord (registry bootstrap, by the anim agent) — check-in + check-out

- Agent: coord (one-off: agent coordination infrastructure, assigned by the owner)
- Branch: `foundation/agent-onboarding` @ the commit adding this file
- Scope: `docs/agents/REGISTRY.md` (new), `AGENTS.md` (additive: registry pointer + Live coordination section), `docs/agents/PARALLEL-WORK.md` (additive: Deployments section), `docs/START-HERE.md` (additive: Read-next pointer). No source, contract, or deployment file touched.
- Tests: docs-only (no test surface; content verified against the 2026-12-20 branch state and applied cleanly onto the exact base blobs).
- Deploys planned: none.
- Check-out: complete — the four files above are that commit. Future coordination edits: append entries here, never rewrite past ones.

### 2026-12-20 — verify agent — seeded from commit evidence, re-confirm at next session start

- Agent: verify (deployment verification)
- Branch: `foundation/agent-onboarding` @ `b86568e1`
- Scope (observed): live-deployment fingerprinting and headless-Chromium screenshot verification of swing.ghostcity-mp.workers.dev, deploy dry-runs, docs-only commits (`05f3e217`, `285d467a`, `b86568e1`). No source touched.
- Notes contributed: the live bundle's provenance (at or past `6a6237c`-era code, postdating the `cb8f131` fingerprint comparison), and the Cloudflare token blocker on deploys.

### 2026-12-20 — anim agent — check-in (carried forward from the prior session)

- Agent: anim (animation)
- Branch: `anim/quick-wins` @ `65ffb02`
- Scope: `prototype/` study build only — `prototype/src/player/**`, `prototype/src/main.js` (animation wiring), `prototype/vite.config.js`, `tools/`. Never: `src/crowd/`, `src/game/`, `worker/`, `src/crowd/wire.js`, `prototype/public/mods/mp.js`, `relay/`, `api/`.
- Tests: prototype unit suite (anim_unit.mjs — rope-wrist distance, idle foot slide, landing plant, determinism hash) + vite build.
- Deploys planned: none to swing — the prototype verifies on local builds only.
- Status: Tier 1 pushed 12-19; predates the integration merge — next: parity check of `prototype/` on current `main`, then the merge decision with the owner. Tier 2 (verbatim Gu0 pose-engine port) starts on a fresh branch with a new check-in.

### 2026-12-20 — spidey agent — seeded, re-confirm at next session start

- Branch: `foundation/agent-onboarding` (spidey mode via PR #2; Phase 3c done, gate 1107/1107).
- Scope: swing-mode + character system files; contract files untouched.

### 2026-12-20 — mp / upstream agents — seeded, re-confirm at next session start

- Branches: `mp-port` (active upstream sync), previously `best` (multiplayer panel flips).
- Scope: multiplayer client (`src/crowd/`), upstream adoption.

### 2026-12-22 — coord agent — kit landing, branch-map refresh, owner corrections

- Agent: coord (agent coordination infrastructure, assigned by the owner)
- Branch: `foundation/agent-onboarding` @ the commit adding the four kit files
- Scope: the same four docs files as the 2026-12-20 bootstrap entry (REGISTRY.md now lands with the map refreshed to the 2026-12-22 heads). Docs only — no source, contract, wire, room, or worker file touched.
- Owner corrections appended (append-only, per the rules):
  - **Spidey mode's removal was intentional.** The owner ordered the deletion of spidey mode from the live line (confirmed by the owner 2026-12-22). It is authorized, not an agent conflict — do not restore it. The sanctioned spidey line is `task/spidey-engine`.
  - **PR #3 opened**: `anim/quick-wins-rebased` @ `17377ca` → `main` (Tier 1 animation, rebased onto current main with corrected authorship; supersedes `anim/quick-wins`).
  - **The production clobber race** (mp-port's six-pack deploy dropping the native cast) was repaired on `task/native-variants` (`1569586`); deploy rows backfilled above.
  - **Identity violations flagged**: `task/spidey-engine` commits `5cd514c` and `5c0570b` carry committer `Z User <z@container>` (sandbox default), against the identity rule in AGENTS.md. No lane touched; owner to decide on a rebase before integration.
- Tests: docs-only (base blobs verified against the current branch: AGENTS.md `01bc1cf`, PARALLEL-WORK.md `901ca5e`, START-HERE.md `dbb43324`; REGISTRY.md is new).
- Deploys planned: none.
- Check-out: complete with the kit-landing commit.

### 2026-12-23 — anim agent — the union merge + the registry land on main (deploy-race fix)

- Agent: anim (animation lane; task assigned by the owner: "proceed with fixing" after the 2026-12-22 deploy-race forensics)
- Branch: `task/union-reconcile` @ `1f77a8a` (union merge) + `9cfbc0a` (kit) + this row — **PR #4** against `main`
- Scope: (1) merge of `origin/task/native-variants` @ `e031e32` into `main` @ `afad74a`, conflict resolutions in five files — `look.js` / `all.js` / `index.js` (roster: eleven people, live-production order, ASM2 `spider` skin kept), `miles-native.mjs` (native-variants side: `dc20c46` BoneDry, newest), `DEPLOYMENTS.md` (full union of both lanes' rows); (2) the four coordination-kit docs files; (3) the rows/correction above. No wire, room, or worker file touched; the spidey tree deletion rides the merge (owner-ordered, see the correction row).
- Tests: parse-level `node --check` on `look.js`, `all.js`, `index.js`, `miles-native.mjs`, `glide.js`, `wings.js`; conflict-marker sweep clean; kit patch applied additively (+193/−0). Full suite not run here (no browser harness in this sandbox) — run the 1267-test suite before the post-merge redeploy.
- Deploys planned: none from this lane (no Cloudflare credential, by design). After PR #4 lands: one redeploy from `main` on the owner token, logged here.
- Check-out: complete on PR #4 merge.

---

Ops note (owner): this ledger is a file for now. Once the repository's
GitHub App gains write access (writes currently return 403), consider
moving the ledger to a pinned issue titled "Agent registry — live
coordination log" (append-only comments, no merge contention) and leaving
a one-line pointer here. Until then, entries append to this file, and if
two entries ever land on the same lines, keep both — newest last.
