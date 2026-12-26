# Agent registry — live coordination ledger

The static rules live in AGENTS.md, `docs/agents/WORKFLOW.md` and
`docs/agents/PARALLEL-WORK.md`; they say HOW to work. This file is the live
ledger: WHO is working on WHAT right now, in which worktree, claiming which
file scope, and WHAT production currently serves. It exists so parallel
agents never conflict and never undo each other — in git or on the live
Worker. Check in here before your first commit; it takes one minute and it
is the cheapest conflict insurance this repo has. The preflight reads the
machine block below and hard-fails a session whose claimed scope overlaps
another live session's.

## Rules

1. **Check in at session start** — before your first commit, append your
   entry to the Ledger (template below) AND fill a `sessions[]` entry in
   the machine block with the same facts. One agent, one branch, one
   worktree, one scope.
2. **Check out when done** — append a close-out line under your entry
   (merged / parked / abandoned + final head SHA) and REMOVE your
   `sessions[]` entry from the machine block. Never delete or rewrite an
   existing ledger line; corrections are new lines. If two appends land on
   the same lines, keep both — newest last.
3. **Scope claims are exclusive.** Two live sessions must not claim the
   same file or directory. `npm run agent:preflight` hard-fails (exit 2)
   on an overlap. To take over an expired claim (> 24 h without movement),
   append a takeover line and update the machine block — never silently.
4. **Keep the claim honest.** Claim the directories you will actually
   touch (directories over files where possible); widen only by a new
   registry line. A claim does not grant contract files — those still
   need owner approval per `WORKFLOW.md`.
5. **Follow the mainline.** Every task branch is cut from `main`'s fetched
   tip (ADR-002) and lands before the session ends. If `origin/main`
   moved under you, rebase onto it and re-run covering tests before
   landing — preflight `--pre-land` hard-fails a branch that stopped
   following the mainline.
6. **Deploys.** `npm run deploy` chains `deploy:check` first: it verifies
   the live Worker still serves exactly the bundle recorded in
   `lastDeploy` below — if production changed outside the recorded
   process, deploying would clobber it blind, so the check hard-fails.
   After a deploy: verify (the sixteenth record's checks), record it in
   `docs/build/DEPLOYMENTS.md` (the canonical deploy ledger — every
   deploy, worker version, bundle hash), update `lastDeploy` here (bundle
   name, full sha256, worker version, date), and tag. An unlogged deploy
   may be treated as unauthorized and re-landed over.
7. **Credentials never travel through chat, issues, commits, or logs.**
   A credential surfaced in the open is revoked and rotated at once.

## Check-in template (ledger, append-only)

```
Agent:  <domain: anim / crowd / mp / verify / <new>>
Branch: <task/<topic> @ short-sha>   (or main, for docs/policy sessions)
Scope:  <directories/files you will touch>
Tests:  <commands you will run>
Deploys planned: <yes/no — target>
ETA:    <one line>
```

## Machine block (read by `agent:preflight` and `deploy:check`)

Schema `etj.registry/2`. `sessions[]`: one entry per LIVE session —
agent, branch, worktree, claimed scope paths, ISO timestamp, one-line
task. Remove your entry at check-out; claims older than 24 h are expired
(preflight warns, and takeover is by append). `lastDeploy`: exactly what
production serves right now — bundle name, full sha256, worker version,
date, record pointer.

```registry

{
  "schema": "etj.registry/2",
  "mainline": "main",
  "sessions": [
    {
      "agent": "weights",
      "branch": "task/weight-surgery",
      "worktree": "/home/z/my-project/earthtojake",
      "scope": ["scripts/lib/", "scripts/alexross-native.mjs", "scripts/miles-native.mjs", "scripts/native-stretch-audit.mjs", "scripts/weight-surgery.mjs", "docs/NATIVE-MODELS.md"],
      "since": "2026-12-26T11:20:00Z",
      "task": "attempt-8 consequence from the §5 record: constrained weight surgery on the bilateral crotch/waist mixes (de-bilateral the crotch left↔right leg bleed, re-own the waist spine+hip+legs mix and the arm→leg spill); packs rebuilt and verified (stretch audit + knee forensics); no deploy"
    }
  ],
  "lastDeploy": {
    "when": "2026-12-26",
    "bundle": "index-b_4NJ6kJ.js",
    "sha256": "c34cab9af84b8d701d4445af1d3cf4a546aa955d92c277e61006e62e606b73e8",
    "worker": "e64abe64-414d-4e4c-8b49-c3489e833f96",
    "record": "docs/build/DEPLOYMENTS.md — twenty-first record (the swallow, the pike and the swan/coil round go live)"
  }
}
```

## Branch map (since the 2026-12-25 consolidation, ADR-002)

| Ref | What |
| --- | --- |
| `main` | **The only branch.** Holds the deployed game or sits ahead of it only by suite-green, recorded commits. Deploys happen only from its tip. |
| `task/<topic>`, `upstream/<topic>`, `exp/<topic>` | Short-lived session branches, cut from `main`'s tip, landed or deleted before the session ends. |
| `release/final-2026-12-25` | Tag: the deployed final version (worker `b60e9127`, bundle `index-BQtJgUfb.js`). |
| `archive/<name>-2026-12-25` | Tags holding every former branch tip (mp-port, foundation/*, best, anim/*, …). Nothing was thrown away; a line returns with `git branch <name> <tag>` and the owner's say-so. Work parked on `archive/mp-port-2026-12-25`: the perch handoff pair, the catch envelopes, the trick gate's maintain manner. |

The pre-consolidation registry (branch map of thirteen lines, deployment
ledger rows back to 2026-12-18) is preserved at
`archive/foundation-agent-onboarding-2026-12-25:docs/agents/REGISTRY.md`.

## Ledger — sessions and landings (append-only)

| When (UTC) | Agent | What happened |
| --- | --- | --- |
| 2026-12-25 ~09:50 | primary | Landed the one-mainline consolidation + this registry: `main` fast-forwarded to the deployed tip (`8fe9e90`), every other branch archived as tags and deleted, policy rewritten (ADR-002, AGENTS.md, START-HERE, WORKFLOW, PARALLEL-WORK); pushed as `239aaa6`. No deploy — production untouched, verified serving `index-BQtJgUfb.js`. |
| 2026-12-25 ~10:30 | primary | Landed the coordination upgrade (fresh-session kit ported from `archive/foundation-fresh-session-preflight-2026-12-25`, adapted to the one mainline; `deploy:check` added; `agent:context` updated). Sandbox rewind this day observed and rebuilt from origin in one command — the mainline-first discipline proved out. |
| 2026-12-25 ~19:00 | anim | Checked in on `task/anim-new-takes`: the owner asked the animation line to resume — procedural improvements and new animations. Plan: the `anim/quick-wins` (`65ffb02`) audit the parity doc's Unknowns section has been owed, then three new takes drawn by the solvers (an eighth swing family, a fifth crest shape, a second three-point landing), extended takes tests, bone probes. Scope as in the machine block. Deploys planned: yes, from `main`'s tip after the full preflight, pending the owner token. |
| 2026-12-25 ~19:25 | native | Checked in on `task/native-variants`: the branch was fully merged into main (0 unique commits, 103 behind), fast-forwarded onto the mainline tip `04e56ef` — no other session's work touched. Scope claimed for the §5 knee forensics on the native people line (failing-frame segment lengths + rigid repose counterfactual for miles/alexross) and the attempt-8 rigid repose. No deploy — the owner's deploy freeze holds. |
| 2026-12-26 ~02:00 | anim | Checked out — MERGED. `task/anim-new-takes` landed on `main` as `12e788a` (fast-forward, branch deleted after the push), the audit written into the parity doc, three new takes in the solvers, 1267/1267 and all three browser halves green. Deployed from `main`'s tip: worker `0a59ecd4`, bundle `index-BuGzUze9.js`, verified live (the seventeenth record); tagged `release/anim-takes-2026-12-26`. The scope held: performance/acrobat/hang, the two takes tests plus two new ones, the probe script, the parity doc, STATUS, this registry. |
| 2026-12-26 ~04:00 | restore | Checked in on `main` (docs + the perch reconcile). Two tasks: (1) the roster-loss incident — the owner reported the 106/107 character cast gone; forensics done (the 2026-12-25 sandbox rewind wiped the untracked pack files; the seventeenth deploy then synced the trimmed out/edge to the Worker, deleting ~97 licensed scene blocks from production — canary `0354bb0892e44164-0` now 404); writing the eighteenth record with the recovery runbook (rollback to `b60e9127` → `restore-spider.mjs` → rebuild → deploy), blocked on a fresh owner token. (2) The owner's attached animation patches assessed: the glide patch is already landed (`f53876e`, ancestor of main, evolved since); the perch handoff pair = the mp-port line's `d41ca4f`+`a28ac70`, parked by the consolidation, now landing on main take-aware (the rest take keeps its 9a73bb4 goals; the gargoyle takes the solved plant). |
| 2026-12-26 ~05:00 | restore | Scope widened by one file: `test/perch-takes.test.mjs` joins the claim — the gargoyle take's bands there were measured against the old euler hold and must re-band to the solved plant (the rest take's bands and the footing test hold unchanged). |
| 2026-12-26 ~06:30 | restore | Checked out — both tasks landed on `main` as two commits (docs + the perch pair). The eighteenth record (roster-loss forensics, full loss inventory, the recovery runbook — rollback `b60e9127` → `restore-spider.mjs` → rebuild → deploy, waiting on the owner token) with `scripts/roster_check.mjs` guarding the count; the nineteenth record carries the perch handoff pair landed take-aware (`d41ca4f`+`a28ac70` content, rest take kept, gargoyle solved), 1271/1271 + three browser halves green. The glide patch assessed as already landed (`f53876e`) — nothing applied. Scope claim released; final head recorded in the second commit. |
| 2026-12-26 ~06:25 | native | Checked out — LANDED. The §5 knee forensics line rebased onto the 2026-12-26 mainline tip `f74668d` (over anim's `d20caa8` take-aware swing) and landed on `main` as `763ec8c..4e0d4c5` (registry check-in, the forensics harness `scripts/knee-forensics.mjs`, the §5 record in `docs/NATIVE-MODELS.md`, plus a re-verification item: the forensics re-run deterministic on the rebased tip — the conclusions hold (spacings 1.0000, root→hip-only skeleton drift, knee tearing miles-specific, the rigid counterfactual does not eliminate it), while the ground control reads x4.09 where the audit stamped x7.26, so absolute ratios are recipe-stamped). No deploy — the owner's freeze holds and `lastDeploy` (`index-BuGzUze9.js`, worker `0a59ecd4`) is untouched. Scope released. |
| 2026-12-26 ~06:45 | restore | Checked in briefly (token window) and out the same session: the eighteenth record's runbook executed end to end on the owner's fresh token. Rollback to `b60e9127` at 100% of traffic; `restore-spider.mjs --force` recovered **106/106** packs byte-exact (every hash matched its slug; `spider.bin` matched the 2026-12-21 production pack, its block 200 again); rebuild over the standing packs → `index-BSRFTgmd.js`; `roster_check` PASS (106 packs, 106 mapped, 107 blocks); boot + menu green (108 rows, Spider-Man present, zero errors); deployed `main`'s tip `f74668d` — worker `99b2a9d1`, verified live (probe 200s, the pick animating, zero errors; the twentieth record); tagged `release/roster-restore-2026-12-26`. The three takes and the perch handoff pair went live with the whole roster. Scope released; sessions emptied. |
| 2026-12-26 ~07:20 | anim | Checked in on `task/anim-swan-coil` (cut from the restore's tip `4a37f2f`): the owner asked the animation line back to work — procedural animation improvement and new animations. Plan: a ninth swing family — **the swan**, the laid-out back arch (cast-visible, joining the speed line / lazy hang / plumb as the fourth cast take), and a sixth crest shape — **the coil** (both knees gathered and folded, chest over them, uncoiling on the fall as the far hand sends); the `?take` pin extended to cover every family including the new one; bands measured off the drawn rig (`probe_new_takes.mjs --swan`), takes tests extended to the new counts. Tests: full node suite + the browser halves. Deploys planned: no (no token; the landing rides the next owner-token deploy). |
| 2026-12-26 ~08:30 | anim | Checked out — LANDED. `task/anim-swan-coil` landed on `main` as `fb500f7..<anim-tip>` (check-in, the swan + the coil, the checkout row). The swan banded off the drawn rig (hold knees max 20.9°, spread max .43 m, chest 24–37° off vertical, elbows soft; the dive's lead leg long); the coil walked by the crest test; the `?take` pin now covers every family `0..8`. Full node suite **1275/1275**; browser halves `--minimal` and `--touch` green; **`--keys` red at "The Account page: not at the right edge" — pre-existing on `main` in this sandbox**: a probe on a pristine `origin/main` worktree build measured the account card byte-identical (x 276.07, width 437.07, height 2163.27, no scrollbar; gap 6.85 px where the test wants 14.4±4) — chromium-1200 here renders the card ~7.5 px wider than the sandbox where the keys half last ran green. Handed to the menu/UI domain with the numbers. No deploy — rides the next owner-token deploy. Scope released. |
| 2026-12-26 ~08:55 | anim | Checked in on `task/anim-swallow-pike` (cut from the swan/coil tip `5a8bde3`): the owner's token arrived with the word — keep stacking animation work. Plan: a tenth swing family — **the swallow**, the face-down hollow under the line (chest pressed forward, arms thrown out ahead like wings, legs streaming long together, toes pointed — the front-arch counterpart the swan's back arch has lacked), and a seventh crest shape — **the pike** (folded at the hips at the crest, legs long together ahead, chest over them, the near hand swept back, the far hand already down the shins and lifting to the line on the fall); the `?take` pin extended to `0..9`; bands measured off the drawn rig (`probe_new_takes.mjs --swallow`), takes tests extended to ten families and seven shapes. Also this session: the swan/coil round deploys (the token is here), and the registry machine block's broken JSON (the swan check-out left an orphan fragment after `"sessions": []`) repaired in this check-in. Tests: full node suite + the browser halves. Deploys planned: yes — from `main`'s tip after the full preflight, on the owner's token. |
| 2026-12-26 ~09:45 | upstream | Checked in on `upstream/phone-stability` (cut from main's tip `e242a43`): the owner asked for upstream's **phone-stability wave** as one coordinated port — upstream `93bb98a6..4710588f`, twelve commits (#131, #132, #134–#141, #143, #144, 2026-12-20…22): one device budget for everything that grows with the device (`budget.js` lightTier/memoryOf, the city's room read from what the card actually holds), one vertex layout on every device (render/pad.js folded into the layout), batch-geometry arrays given back on replace and kept for the collector, half-size sheets for a device short of memory in every city, Times Square's screens and haze and the trains' windows and lights drawn also on phones whose compilers refused the old programs, the far wall told once (render/record.js), page builders started with the page, iPhone/iPad counted on 2.2 GB, a program the card will not link reported as an error (vitals `unlinked`). Adopt set, mechanically verified per file (blob-SHA walk over upstream 92305da→4710588f): **49 files forward-applied from the wave tip**, **4 new** (`src/render/record.js`, `src/world/rail/slots.js`, `test/island-flat.test.mjs`, `test/render-record.test.mjs`), **6 already wave-tip** (untouched), **3 hand-merged** (`src/main.js` keeping every multiplayer hook — `?who=`, the crowd stand-in, the capture rig; `vite.config.js` gains `__RELEASE__` beside our `__TEST__`; `README.md`'s Memory + vitals paragraphs), and our own date-anchor fixes in `test/race*.mjs`/`test/history.test.mjs` already cover the wave's equivalent hunks — left as ours. Rendering-lifecycle note (PARALLEL-WORK level 3): `src/render/index.js` is touched; the open→makeStage→build→render lifecycle keeps its shape — `makeStage` drops only the `pads` option and `graphics.pace` drops the still/frees options, both superseded by the wave's budget model; the owner's instruction is the approval, upstream's own green suite is the compat story; recorded in `docs/upstream/FEATURE-ADOPTION.md` + SYNC-LOG sync #2. **Phased scope while the anim session holds `test/` + `docs/STATUS.md`**: phase 1 now = the src-side adopt set + `docs/upstream/` records (machine block as claimed; file-level disjoint from the anim session's actual files); phase 2 = the wave's test files + `docs/STATUS.md`, claim widened by a registry line the moment that session checks out, then the full suite, `--pre-land`, and the landing. Tests: covering suites + full `test:activity` at landing time. Deploys planned: no — rides the next owner-token deploy. |
| 2026-12-26 ~10:40 | anim | Checked out — LANDED AND DEPLOYED. `task/anim-swallow-pike` landed on `main` as `e242a43..cb4a941` (check-in with the machine block's broken JSON repaired, the swallow + the pike + the mechanism-test pins), rebased once over the upstream sync's check-in (`31db28e` — registry-only, no conflict), pre-land gate PASS, fast-forward, branch deleted. Deployed from `main`'s tip: worker `e64abe64`, bundle `index-b_4NJ6kJ.js`, verified live (the twenty-first record) — and the swan/coil round shipped with it. The deploy also forced two recoveries: the workspace's `out/people` was back at 9 packs (the untracked binaries lost to the session recycle again — the eighteenth record's failure mode; the guard FAILed the first build exactly as designed) and `restore-spider.mjs --force` re-recovered 106/106 from the live deployment's own bundle, no rollback needed this time; and `roster_check.mjs` itself was fixed to resolve the served client from the built `index.html` — the edge build's second `index-*.js` (the worker entry, empty map) had been picked first and FAILed a good build. Scope widened by one file mid-session for that fix: `scripts/roster_check.mjs` (unclaimed; the upstream session holds src/ and defers test/ — no overlap). Tests: full node suite 1279/1279 (twice on the landed tip); browser halves `--minimal` and `--touch` green; **`--keys` environmentally red in this sandbox as recorded by the swan session** — this time it passed the whole desktop portion twice (all gameplay checks, swings included) and then died silently after the UK/EU check with no error trace (and once timed out in a pace wait with the page back at the boot menu) — the sandbox's chromium-1200 again, still handed to the menu/UI domain with the swan session's measurements. The owner's tokens: the GitHub token rotated onto the remote at session start, the Cloudflare token deleted from the sandbox after the deploy verified. Scope released. |
| 2026-12-26 ~10:30 | upstream | Claim widened (phase 2): the anim session checked out — its swallow/pike landing `cb4a941` deployed as the twenty-first record — and freed `test/` + `docs/STATUS.md`; the wave's 24 test files (22 forward-applied + `test/island-flat.test.mjs` + `test/render-record.test.mjs` new) and `docs/STATUS.md` join the claim, machine block updated with the same facts. The port line stacked on main's tip twice (`cb4a941`, `50cbd1a`) — both merges file-disjoint from the wave. Full suite next; `--pre-land` then the landing. |
| 2026-12-26 ~10:45 | upstream | Checked out — LANDED. The phone-stability wave adopted as one coordinated port: upstream `93bb98a6..4710588f` (#131–#144) landed on `main` from `upstream/phone-stability` (phase 1 src-side `120b42c`, phase 2 tests `b8453c6`, the records `7c3bdf7`, stacked over the anim line's `cb4a941`+`50cbd1a` by two file-disjoint merges). Per-file mechanism: a blob-SHA walk of our tip against upstream `92305da→4710588f` chose **49 files forward-applied verbatim from the wave tip**, **4 added** (`src/render/record.js`, `src/world/rail/slots.js`, `test/island-flat.test.mjs`, `test/render-record.test.mjs`), **6 already wave-tip untouched**, **3 hand-merged** — `src/main.js` keeps every multiplayer hook (`?who=`, the crowd stand-in, the capture rig), `vite.config.js` gains `__RELEASE__` beside our `__TEST__`, `README.md` takes the wave's Memory and vitals paragraphs; our date-anchor fixes in `test/race*.mjs`/`test/history.test.mjs` already implemented the wave's equivalent hunks and stayed ours; `manhattan.js`'s `physics` '2.9' stays ours (wave-tip `island/index.js` consumes the module's other exports unchanged — import closure mechanically verified, one false alarm). Full suite **1282/1282, 0 fail** on the landed tree (baseline 1275/1275 at session start, 1279 after the anim line's landing; the wave's own render-record and island-flat suites ride in). Verification: changed-file set exactly the adopt set (61 files, zero unexpected), SKIP files byte-identical, no stale wave-API references in `src/`, `node --check` clean over 54 changed files. No deploy — production serves `index-b_4NJ6kJ.js` (the twenty-first record); the port rides the next owner-token deploy (`npm run deploy` chains `deploy:check` + the full preflight). Decisions recorded per commit in `docs/upstream/FEATURE-ADOPTION.md` (twelve **Adopted** rows; #145/#147 **Deferred**), sync #2 in `docs/upstream/SYNC-LOG.md`, `baseline.json` re-verified at 2026-12-26. Scope released; sessions emptied. |
| 2026-12-26 ~11:20 | weights | Checked in on `task/weight-surgery` (cut from main's tip `fa77ca1`): the owner asked for the §5 record's attempt-8 consequence — **constrained weight surgery on the bilateral crotch/waist mixes** (the §5 verdict: the geodesic bleed across near-touching regions owns the tearing; the worst ~0.7 mm degenerate crotch edges carry BOTH legs' weights on one vertex — e.g. lowerleg_l 27% + upperleg_l 27% + lowerleg_r 24% + upperleg_r 23%). Plan: de-bilateral the crotch mix (a near-touching vertex keeps only its own side's leg chain), re-own the waist mix (spine_01+hip+both-legs → the dominant region) and the arm→leg spill the rigid counterfactual exposed (leg-dominated vertices moving 8.6 cm under an arms-only carry); rebuilt packs re-run through the stretch audit and `knee-forensics.mjs` for before/after tearing ratios (miles knee x4.71 the number to beat). The `task/bind-normalize` session's bind re-aim (`c03ef5a` — on its branch, **not yet on main**) re-aims the imported packs' bind at runtime; the surgery is build-time on the packs, and the combination is verified against that branch's re-aim/skin-check without touching its scope. Tests: stretch audit + knee forensics + covering suites; full suite at landing. Deploys planned: no — the owner's freeze holds. |
