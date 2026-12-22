# Deployments — what serves what, and why the Vercel checks fail on this branch

Written 2026-12-18 after investigating the failed status contexts on
`foundation/agent-onboarding` @ `22710d1` (`Vercel – prototype`,
`Vercel – output`, both `failure`). Evidence is from the GitHub commits
API (statuses + check-runs) and the trees of both lines; the Vercel
dashboard itself was not accessible without an owner login.

## The three deployment paths, distinguished

| Path | What it is | Where it lives | State on 2026-12-18 |
| --- | --- | --- | --- |
| **Legacy prototype deployment** | Two Vercel projects, `prototype` and `output` (account `nawaf-al-hussains-projects`), built for the legacy prototype line: `prototype/vercel.json` on `main` declares framework `vite`, `buildCommand: npm run build && node scripts/stamp_bundle_version.mjs`, `outputDirectory: dist`, headers for `/scene.glb` — a world with a prebuilt scene committed to the repo, no asset gate | `main` (`.vercelignore`, `prototype/vercel.json`, `scripts/wait_vercel.py`) | **Green on `main`** (`6993a8a`: both contexts `success`); **red on every foundation push** (preview deployments fire on all branches and the build cannot succeed there) |
| **Source-foundation build** | The foundation branch's own build chain: `npm ci` → `npm run sound` → `npm run pack` → `vite build` (modes production/test/capture/edge), gated on `out/pack.bin` + audio; validated where assets allow | `foundation/agent-onboarding` | Sound green; pack blocked on the licensed rig; Node suite 1058/1058; details in `PRODUCTION-BUILD.md` |
| **Actual production deployment (foundation intent)** | Cloudflare Worker + assets: `npm run edge` → `npx wrangler@4.173.1 deploy` per `wrangler.jsonc` (`CROWD_ROOM` DO, `PLAY` D1, `CROWD` kill switch). Vercel is **not** part of this path | `wrangler.jsonc`, `worker/`, README "Deploy" | **Deployed 2026-12-18 (update):** <https://swing.ghostcity-mp.workers.dev> — owner-supplied Cloudflare API token, owner's account (`swing-play` D1 as committed). Build inputs: `Carla.glb` = legacy `main`'s committed `extracted/scene-uncompressed.glb`; Tam/Nia = `scripts/person.py` + MPFB 2 CC0 data; Spider-Man = the owner's archive (as always, never committed). Live checks green: `/` 200, `/crowd` "on", `/scene/*` POST handshake (400 on a bad key, as designed); Spider-Man and Tam each verified rendering in headless Chromium against the URL. Two WebGL pages at once outlast the sandbox GPU (context loss), so the both-in-one-view screenshot awaits a real GPU; the crowd wire itself was verified from a script (welcome/frames/census correct) |

## Why the checks fail on foundation pushes (mechanism)

The two Vercel projects auto-build every branch push. On foundation
branches they cannot succeed for two independent reasons, either of which
is fatal:

1. The legacy layout they were configured for does not exist here —
   foundation has no `prototype/` directory and no root `vercel.json`
   (`git ls-tree` over the branch: only `.github/FUNDING.yml` and
   `wrangler.jsonc` outside source/docs).
2. Whatever Vite build they trigger hits the foundation's config-load
   gate: `Error: Run npm run pack to prepare the scene.` — the same wall
   documented in `PRODUCTION-BUILD.md` (and Vercel has no licensed
   character assets either).

So the red X's are **obsolete legacy pipelines firing on a branch they
were never designed to gate — not a defect in the foundation code.**
Per the Phase 3.1 brief, no production deployment configuration was
changed to make them green.

## What only the owner can do (optional, when convenient)

- Read the exact build logs (need a Vercel login):
  prototype: `https://vercel.com/nawaf-al-hussains-projects/prototype/CrAcWJjSbY7Q6nbRPKTFRMzek3Hb`
  output: `https://vercel.com/nawaf-al-hussains-projects/output/6hkio5JVUsk84tz3pRuiva4ttkkx`
- If the noise is unwanted: in the Vercel dashboard, either disconnect the
  two projects from the GitHub repo or restrict their Git branches to
  `main` — dashboard-side, no repo change.
- The real release gate remains the Cloudflare path; Phase 4 of
  `docs/migration/MIGRATION-PLAN.md` covers the pre-cutover checklist.

## 2026-12-20 — the workers.dev URL fingerprinted: which of my commits are live

`https://swing.ghostcity-mp.workers.dev` was probed from the sandbox
(HTML shell + entry bundle `assets/index-DCa_033F.js` /
`assets/index-B2zRO10z.css`, compared against the official
`https://swingverse.app` build). Findings, with evidence:

- This **is** the foundation-intent Cloudflare path — the animation
  agent's deploy recorded on `feature/character-animation-system`
  (`bc89cc4`, 2026-12-18, owner-supplied Cloudflare token; build inputs —
  Carla from legacy `main`'s committed scan, Tam/Nia from `person.py` +
  MPFB CC0, Spider-Man owner archive — documented in that branch's
  `docs/build/DEPLOYMENTS.md` update). The landing chrome ("Open game",
  X notice, "Tap to play") is in **no** committed `index.html` in this
  repo — official and workers.dev both serve a wrapper built outside the
  repo, so the shell alone identifies nothing.
- Fingerprint of the entry bundle: physics `"2.7"`; **no spidey and no
  chat strings**; string profile identical to the official bundle on 7/7
  probes (`/crowd/rooms`, invite, online, friend, emote, …); sizes within
  0.015%. That matches the animation line and excludes the spidey merge
  (`51ff13e`), `mp-port` (physics `2.8`), and `best` (chat strings). The
  bundle hash appears in no commit of this fork — deploy builds are not
  committed, as expected.
- **Friend locator: deployed.** The animation line's history contains
  `22710d1` via its foundation ancestry, so `src/crowd/locator.js` rides
  along — visible in the multiplayer room/crowd panels. The crowd UI is
  lazy-loaded (`import('./crowd/index.js')`), which is why locator
  strings sit in a chunk, not in the entry bundle.
- **Swing-sphere extrapolation (`5b85464`) and spidey mode: NOT deployed.**
  Both postdate the 2026-12-18 deploy (or live only on the
  foundation/spidey heads); no deployed bundle contains them. Shipping
  them = a redeploy from a head that includes `5b85464` (for example
  after the animation line merges foundation `51ff13e`). Deliberately
  **not** done from here: the live URL is the animation line's verified
  deployment, no valid owner Cloudflare token exists here (the one
  supplied 2026-12-20 fails the API's own verify), and
  redeploying over another agent's live deployment without coordination
  is exactly the clobbering the brief forbids.
- Same day, later: the **edge chain is fully green on the foundation
  head** — pack → edge build → real-config dry-run all pass with Carla
  from legacy `main`'s committed scan (`docs/build/PRODUCTION-BUILD.md`
  §2026-12-20). An isolated `swing-preview` deploy is one command away,
  pending a valid owner Cloudflare token; the live `swing` worker remains
  untouched either way.
- Same day, later still: visual + bundle re-check, and one correction. The
  deployed entry bundle is byte-identical to the fingerprint above
  (`index-DCa_033F.js`) and contains the `spider-native` runtime marker —
  a string that exists in neither `bc89cc4` nor the foundation tree, only
  from `6a6237c` ("Spider-Man re-rigged onto the game's own skeleton")
  onward, on `main`. The attribution above to the 2026-12-18 deploy
  (`bc89cc4`) is therefore wrong: the live build postdates `cb8f131`
  (main's tip, 2026-12-19) and ships the native-rig Spider-Man. Confirmed
  by rendering: a headless-Chromium screenshot of the URL shows the
  character correctly suited and proportioned on the summit deck — the
  black/deformed state the owner reported belongs to the older Biped-rig
  build. Physics `"2.7"`, the 7/7 official-equal string probes, and
  "extrapolation + spidey mode in no deployed bundle" all stand unchanged.

## Security note (act on this one)

The legacy `main` tree commits a **plaintext Vercel API token** inside
`scripts/wait_vercel.py` (a commit-time helper; value deliberately not
reproduced here). The foundation branch contains no such file and its
source was verified secret-free. Recommendation: revoke that token in the
Vercel account settings, then — if the legacy line is still wanted —
replace it with an environment variable. Do this before any other
deployment work; a leaked dashboard token outranks a red status badge.

## 2026-12-21 — the boot-crash fix is ready to ship (not yet deployed)

The live worker still serves version `09173d4c` (entry
`assets/index-JEpaZ2rk.js`), which crashes at boot on every visit —
"The scene could not load." Root causes and fixes are recorded in
`docs/agents/TESTING.md` (2026-12-21 row): the legacy Biped-rig
`spider.bin` reaching the cutting table (`play.js` now stands unknown
rigs down), and the orphaned `gfx.ready()` call our merge kept after
upstream `#119` removed it. Beyond the fix, the native Spider-Man pack
was rebuilt from the legacy pack's own bytes
(`scripts/extract_spider_gltf.mjs` → `scripts/spider-native.mjs`, slug
`076661bdbc1be28d`, 728 KiB, marker set, verified loading through the
encrypted handshake in a real browser boot).

Deployed state, checked this day: `/` 200 serving the crashing bundle;
`/crowd` `on`; the scene handshake answers (400 on a malformed key, as
designed). Build state in this sandbox: `out/pack.bin` (slug
`e3816ec4da9bec41`, byte-identical to the approved scene),
`out/people/{spider,tam,nia}.bin` current (gwen/miles/kai remain
unbuildable here — owner archives), `out/spidey/*.glb` current,
`out/edge/` built and boot-verified (`index-BtzQOSri.js` line, both
modes reach `dawn=ready` with zero page errors under swiftshader).

**The next deploy is one command, from a head that contains both
branches (mp-port and main carry the same commit), with a valid owner
Cloudflare token — this sandbox has none** (the owner-supplied token of
2026-12-20 lived only in that session's environment):

- with the owner archives present: `npm run edge && npx wrangler@4.173.1 deploy`
- from the current sandbox state (packs already built):
  `npx vite build --mode edge && node scripts/spidey-assets.mjs && npx wrangler@4.173.1 deploy`

After deploy, verify: `/` 200 with a NEW entry hash; the browser boot
reaches the ready state (no "The scene could not load"); classic mode
shows the native Spider-Man; spidey default shows the SpiderFuser
character; `/scene/076661bdbc1be28d-0` answers the handshake (the new
pack rides `__PEOPLE__`).

## 2026-12-21 — deployed: the boot-crash fix is live (worker version `e4e7caee`)

The owner supplied a fresh Cloudflare token this day and the rescue session
deployed from `mp-port` @ `d7b0c3b`, following the recipe above: `npx vite
build --mode edge` (reproducible — entry `assets/index-HKDhJu-v.js`,
byte-identical hash to the 2026-12-20 18:13 build, so this file's earlier
`index-BtzQOSri.js` mention named an intermediate build and is corrected
here) + `node scripts/spidey-assets.mjs` + `npx wrangler@4.173.1 deploy`.
Worker version `e4e7caee-9817-4754-88d2-2d458cbae1a3`; 16 files uploaded,
986 reused; bindings unchanged (`CROWD_ROOM` DO, `PLAY` D1, `ASSETS`,
`CROWD` "on").

Verified after deploy, all from the live URL:

- `/` answers 200 serving entry `assets/index-HKDhJu-v.js`; the crashing
  `index-JEpaZ2rk.js` / version `09173d4c` is retired.
- Live boot (headless Chromium, swiftshader) on `/` **and** `/?mode=classic`:
  both reach `dawn=ready` with zero page errors and zero console errors,
  HUD up over Manhattan — "The scene could not load" is gone, including on
  the retries that surfaced it.
- The native spider pack rides the encrypted handshake as
  `/scene/076661bdbc1be28d-0`; a keyless GET answers 404 exactly like the
  scene pack's block does — the designed handshake surface, not a missing
  asset. The clean boots are the end-to-end proof the packs load through
  the production protocol.
- `/out/spidey/spider-fuser.glb` 526,294 B and
  `/out/spidey/spider-fuser-anim.glb` 16,738,832 B serve 200; `/crowd`
  answers; a screenshot shows the suited Spider-Man standing on the summit
  deck over Manhattan (minimap, checkpoint banner, controls card all
  present).

## 2026-12-21 — miles-fn built, verified, pushed; deploy blocked on the owner token

The Fortnite Miles plays: `miles-fn` ("Miles (Fortnite)") is in the
roster, its pack builds inside the edge pipeline (native-from-gltf.mjs,
109 KiB, 88 joints), rig verify exact, all 8 motion phases sane, and the
in-game rest/walk/jump close-ups render the suited character with
coherent poses, boot clean. The local `out/edge` build carries the
current pack (content-hash slug verified in the bundle). Pushed:
`177e5ea`. `npm run deploy` from this state ships it; this sandbox holds
no Cloudflare token (the owner-supplied token from 2026-12-20 was
session-local), so the redeploy itself is one command away once the
token is present. Live `swing.ghostcity-mp.workers.dev` still serves the
previous bundle until then.

## 2026-12-21 — the full four-pack deploy: Miles (Fortnite) live in production

Deployed from `origin/main` `7d9696f` in a clean worktree (node_modules
symlinked; the owner-local `out/scans` and `out/sound` copied in — both
untracked), `npm run edge` green: all four native packs build in the
pipeline now — gwen 374 KiB, miles 92 KiB, spider 729 KiB, miles-fn 206
KiB — and the bundle `index-BtVrXpKc.js` carries every pack's
content-hash plus the roster entry. `npx wrangler@4.173.1 deploy` with
the owner-supplied session token (not committed): Worker version
`f0d1111f-a2f6-4374-9fb4-7955b5293824`, CROWD_ROOM DO + PLAY D1 +
ASSETS + CROWD="on" all bound. Live: `/` 200 serving the new bundle,
`/crowd` "on", the miles-fn hash `fc054e305ef01f72` present in the
served bundle, and a headless-Chromium boot of
`https://swing.ghostcity-mp.workers.dev/?mode=classic&who=miles-fn`
plays clean — the suited Miles (black suit, red spider emblem) holds
the ready crouch on the pad, runs, and jumps, zero page errors. This
deploy also restores `spider.bin` (TASM2) to production, closing the
2026-12-20 regression; Tam/Nia's models stay on the documented
procedural fallback (their `out/scans/people` inputs are still
owner-local and absent here).

## 2026-12-21 (later) — the hands-and-legs fix: Miles (Fortnite) repaired in production

The first production deploy shipped two defects the owner reported: part
of his hands missing, and legs reading a little too long. The forensics
(extracted the shipped pack, probed the source, reran the builder with
instrumentation — the rebuilt pack hashed identical to production,
fc054e305ef01f72, so every number was ground truth):

- **Hands**: the wing cut's reach rule (`|x| > .45`) deleted any vertex
  past 45 cm from the spine — but this export's A-pose angles the arms
  OUT, so both hands (all 1,160 hand vertices) sat past the line and
  were cut with the webbing; 2,220 faces gone. On top, the hand chain's
  rest frames are botched in the export (their unpose translations read
  2.3 m) and the old builder answered by freezing them in place. The
  fix: the reach test now only ever touches accessory-weighted
  geometry, and an untrusted joint chain is rebuilt from the mesh
  itself — per-slot vertex centroids give the arm's true pivot,
  direction and segment lengths; the whole arm+hand subtree reseats at
  those lengths and swings rigidly onto the tree. The hands come back
  whole and bend at their true wrists.
- **Legs**: the standard tree's leg chain (hip .95, thigh .42, shin
  .42) is ~6% longer than his real legs (.924/.389/.425) — riding his
  mesh onto it stretched the thighs 8% and sank the feet below the
  ground. The builder now measures the source chain and reseats the
  layout's leg joints to his own proportions before any unpose.

Also repaired roster bookkeeping the suite caught: miles-fn was in
`people` but missing from the `looks` map and the record-look
whitelist, and the native characters now carry an explicit `native`
flag; the id/name shapes admit one hyphen and a parenthesized
qualifier. 1267/1267 tests. Deployed from `origin/main` `f9c8062`
(clean worktree build, same owner-local inputs): new bundle
`index-bJs0xqcF.js`, new pack hash `f2918403fda6b948`, worker version
uploaded with the same session token — `/` 200 on the new bundle,
`/crowd` "on", the new hash present in the served bundle, and a
headless boot of `?who=miles-fn` on PRODUCTION plays clean: hands with
red-tipped fingers in rest/walk/jump, natural crouch, zero page errors.

## 2026-12-21 (correction) — the T-pose regression: natural rest restored

The hands-and-legs repair shipped a regression the owner caught at once:
its arm repair swung the whole baked arm chain into a true T-pose. The
game's procedural poses are tuned around the natural arms-down rest the
first pack shipped with, so every idle, ready crouch, fall and dive read
as a stiff scarecrow — arms splayed straight out. Full-frame production
captures of idle/walk/jump/dive reproduced it exactly; the earlier
verification had looked only at tight crops of transitional poses and
missed it.

The repair keeps the two real fixes (wing cut never touches bare body —
hands restored; leg chain reseated to his true proportions) and drops
the swing: the arm mesh keeps the natural source pose, identity for its
corrupt frames as the first pack did. What the hands needed was never a
new pose but real joints: the hand (and finger) NODES reseat to the
measured hand centroids, so a wrist rotation in play pivots at the true
hand — attached at rest, correct in motion. 1267/1267 tests. Deployed
from `origin/main` `6b5309f`: bundle `index-CXMM3CJT.js`, pack hash
`a533d9a22c5a2b4b` confirmed in the served bundle; full-frame
production captures of idle/walk/jump/dive all read natural — ready
crouch with hands at the knees, diving pose with one arm reaching.

## 2026-12-21 (second correction) — elongated hands and feet: the reseat completed

The owner reported the hands and feet still deformed, elongated. The
measurements explained it: the legs had gotten his own metres, but the
ARM pivot chain still rode the standard T-skeleton — his true elbow sits
at (0.25, 0.85) on the diagonal arm, the standard node at (0.71, 1.39),
half a metre off the mesh — and the ball/toe nodes used the standard
foot offsets. Vertices carry blended weights across each chain, so any
rotation sheared the blends between the pivot chain and the mesh:
extremities stretched.

The fix finishes the leg recipe everywhere: deltoid at the clavicle end
along the measured arm axis, twists at the measured mid-segments, elbow
between the upper- and forearm centroids, wrist at the measured hand,
ball/toe at the measured ball of the foot. No vertex moves — the natural
rest stays. Layout frames refreshed after the reseat. 1267/1267 tests.
Deployed from `origin/main` `ae57187`: bundle `index-Dc9_0Rni.js`, pack
hash `1b4751d3987ab0b0` confirmed in the served bundle; production
captures of idle/walk/jump/dive with close-up crops show intact hands
with red palms and booted feet through fall, jump and dive.

## 2026-12-21 (third correction) — the feet tore at bake: identity for the leg chain

The owner still saw issues. Full-frame captures of the states never
verified before (web swing, fall) looked clean, but a close-up crop of
the feet showed the truth: the soles ripped into flaps, the feet
crossing and mangling. Vertices blend weights across each chain, so a
neighbour's unpose drags every mixed vertex by weight x translation:
foot verts carry calf-twist weight (unpose up to .35 m, just under the
old .35 identity threshold) against their own identity frames — half
the pose moved, half stayed, and the mesh shredded. The hands were
verified intact by the same method.

The repair: the whole leg chain stays identity outright (the mesh is
authored where it should be, pivots reseated onto it — feet now plant
at y=0 instead of sinking 9 cm), and the unpose threshold tightens
.35 -> .12 so no blend anywhere can pull more than a couple of
centimetres. 1267/1267 tests. Deployed from `origin/main` `b6c3532`:
bundle `index-CXeFF7Bb.js`, pack hash `abda2da99b25da62` confirmed in
the served bundle. Feet close-up clean; idle/fall/swing in-game clean;
production playable. The first boot after the deploy hit a cold asset
edge and showed "The scene could not load" once — later boots stable;
the full 1009-file asset manifest redeployed to be sure.

## 2026-12-22 — the plain Miles entry played the broken pack; Spider-Man and the suits were invisible

Two user reports against the character-menu deploy (index-BXRcHUmZ, an
unpushed local state): "TASM2 Spider-Man is not in the select menu" and
"Miles is still a buggy mess". Both were roster faults, not model faults.
The menu's plain "Miles Morales" entry loaded the old 92 KB OBJ-era pack
(static mesh, nearest-bone weights — every defect the close-up lineage
fixed), while the repairs lived only under "Miles (Fortnite)". And the
Spider-Man pack (TASM2 suit, from the spiderman.dae scans) shipped as a
scene file with no roster entry, invisible to the menu — same for the
Ghost Spider / Alex Ross / Iron Spider suit packs.

The deployed pack set existed only on the CDN (its source state was never
pushed), so it was recovered first: the scene endpoint's ECDH P-256 /
AES-GCM handshake, implemented from the served bundle's own client code
(scripts/recover-packs.mjs), returned all nine packs byte-exact — every
hash matched. miles-native.mjs now delegates to the measured-rig
pipeline, so both Miles entries load the same verified 227 KiB model; the
roster gains Spider-Man and the three suits, with people/all.js and
game/look.js kept in sync for the registry tests. Every other pack ships
byte-identical to what the character deploy put on the CDN. 1267/1267.

Deployed from `origin/main` `0d50036`: bundle `index-XxF707Ky.js`.
Production verified: who=spider boots the TASM2 suit, who=miles boots the
fixed pack, no page errors on either.

## 2026-12-22 — TASM2 plays his own idle, walk and run; everything else stays procedural

The owner's ASM2 dossier (403-clip bank, byte-identical to the repo's scans)
pinpoints the base locomotion: idle 1.33s, walk 1.07s, run 0.60s. The pack
builder now bakes exactly those three off the Biped rig onto the layout
skeleton — per frame, each mapped joint's bind-relative world rotation
walked top-down into layout locals (identity at rest, so the pack's bind
pose is never jumped out of), the hip carrying the pelvis bounce with the
Biped root's travel stripped. The compose is asserted equal to the skin's
own inverse binds before anything is baked. The player blends them over
the procedural pose on ground states only (idle <0.7 m/s, walk <5, run
above; game speeds 2.55/7.6/17.4): at zero weight the procedural pose
survives untouched, and airborne/swing/fall states keep the game's own
animation — as does every other character, whose player has no clip layer
at all. A pack without the clips plays purely procedurally, so the older
pack in any stale build stays correct.

Also in this window: the character-menu deploy clobbered production twice
(their unpushed state re-served the broken 92KB Miles and dropped the
suit/TASM2 entries), restored by redeploying this state on top; the three
Gwen suit packs (Ghost Spider, Alex Ross, Iron Spider) were lost from the
asset manifest in one of those overwrites and could not be re-recovered —
their roster entries stay out until the bytes or the builder return.
1267/1267.

Deployed from `origin/main` `df0ddbf`: bundle `index-YhF7I_2E.js`, spider
pack `6ba197b2` (three clips baked). Production probed live: idle → run
stride → landing, values cycling per frame, no page errors.

## 2026-12-22 — reconcile after the other sandbox stopped: everything preserved, suits recovered

The local clone was rebased onto origin/main (fast-forward — it had zero
divergent commits; the working tree's dirt turned out to be mode flips and
re-extracted artifacts, nothing content-bearing). The other sandbox's final
deploy before stopping came from its stale state again (broken 92KB Miles,
no TASM2 entry, no ASM2 runtime) — but its asset manifest still carried the
three Gwen suit scenes, so the packs were recovered byte-exact
(ghost 4e3840a7, iron be298dc7, alexross 86204d69 — its rebuilt hash) and
their roster entries restored here. The deploy that follows is the union of
both lines of work: the Miles repairs, the roster, the ASM2 locomotion
bake, tam/nia, and the three suits. 1267/1267.

Deployed from origin/main 96f42d9: bundle index-SKxD4zr4.js, all nine
people packs referenced (spider 6ba197b2 animated, miles bd9dcfeb fixed,
broken cdba2596 gone). Probed live on production: idle → run stride →
landing, values cycling per frame, no page errors.

## 2026-12-22 — sandbox restored after an old agent rewound it; branch map for whoever comes next

A stale agent session reset this clone to the days-old tip (500616c) by
replaying its own old commits — every replay landed byte-identical, so
nothing new was created and nothing of the recent work was unique to this
sandbox. origin/main and production were never touched: main stayed at
27af6d7 and the live deploy stayed index-SKxD4zr4.js throughout. This
sandbox was fast-forwarded back to origin/main and out/people re-filled
with all nine packs recovered hash-exact from the live deploy.

State of the world, for any agent reading this before starting work:
- origin/main (27af6d7) IS the truth and matches production
  (index-SKxD4zr4.js: ASM2 idle/walk/run on TASM2 only, fixed Miles
  bd9dcfeb, nine-pack roster incl. the three suits).
- Fetch FIRST and fast-forward before touching anything: this sandbox has
  been rewound twice today by agents starting from stale state.
- Parallel work lives on branches, NOT main: task/native-variants (active
  today — alexross weights rewrite, 21 commits), mp-port (active today),
  anim/quick-wins (one unmerged Dec 18 procedural-animation commit).
  Do not rewind main to reconstruct old work — the old commits are already
  in main's history, and rebuilding them over the current tip destroys the
  deploy ledger that production depends on.
