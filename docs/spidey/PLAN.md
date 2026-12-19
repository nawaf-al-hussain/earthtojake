# SpiderFuser mode — plan (task/spidey-mode)

Verdict: **possible**. The mechanics are a transform-driven pendulum + parabola
system (no rigidbody), so they port verbatim to Three.js math. Everything the
port needs is present in the SpideyReverseEng checkout:

| Need | Status | Where |
| --- | --- | --- |
| Movement constants (speeds, jump, point launch, gravity falloff) | extracted | `data/params.json` (exact serialized values) |
| 13+2 swing styles with hand-IK, swap times, end-state tables | extracted | `data/styles.json` |
| All swing/locomotion/air/glide/wall/zip clips (91 needed) | cataloged | `data/clips.json`; only `Swing15`/`SwingEnd11` absent (referenced-but-unextracted; styles carry multiple fallback ends) |
| Player state machine (11 layers, 218 states) + parameters | documented | `docs/animations/FuserController.md` in the source repo |
| Swing implementation (per-frame state machine, Parabola3D) | decompiled | `code/ghidra_project/decompiled/FuserSwing/*.c` |
| Web-line rendering parameters | serialized | `WebLine`, `SingleWebLine`, `WebAnimation_PhysicsSpiral` dumps |
| Skinned character mesh | **gap** | OBJ exports have no skin weights; recover from decrypted character bundle (re-acquire APK + `decrypt_user_bundles.py`, then a UnityPy skinned-GLB export) or re-pull bundles from the owner |

Fidelity note: "1:1" means the same math, constants, curves, style tables and
state machine; physics runs frame-rate-dependent in the original (FixedUpdate),
so the port targets behavior-equivalence, verified against the decompiled
bodies and the game's own serialized curves — not bit-equality with Unity's
floating-point order of operations.

## Phases

### Phase 0 — data foundation (this commit)
- `tools/spidey/extract_params.py` — reproducible extraction; committed outputs
  under `src/game/motion/spidey/data/` (params, styles, clip catalog).
- DONE: `Parabola3D`, `SwingMechanism`, `StartSwingMechanism`, `FinalForce`
  and `PickRandomStyle` ported verbatim into
  `src/game/motion/spidey/swing-math.js`; the unnamed tuning floats read
  verbatim from libil2cpp.so at their Ghidra addresses; the serialized curves
  committed as `data/curves.json`. 13 unit tests green.

### Phase 1 — character
- DONE: APK re-acquired (hashes match the v2.05 inventory), 3 encrypted
  bundles decrypted, skinned character exported:
  `tools/spidey/export_fuser_glb.py` -> spider-fuser.glb (2,998 verts,
  4,916 tris, 49-joint Mixamo rig, true T-pose rest derived from bind
  matrices, AdvancedSuit texture embedded) + the 32 suit textures as PNGs
  for runtime suit switching.
- Scale findings: mesh vertices are stored at 1/10 scale; the renderer node
  carried a uniform x10 (Unity applies it post-skinning). The export keeps
  vertices raw, derives the skeleton from the bind matrices (with the 0.1
  root scale), and puts x10 on the outermost ancestor node - matrix-exact.
  Verified: full skinned rest bbox 1.84 units, feet at 0, hands at T-pose.
- DONE: clip conversion — `tools/spidey/bake_clips_glb.py` bakes the 482
  serialized clips (280 IK + 96 muscle + 106 generic, 38 duplicates) into
  `spider-fuser-anim.glb` with 338 `AnimationClip`s on the Fuser rig;
  per-clip manifest records quality/fallbacks. The GLB itself stays
  owner-local (IP posture below); the pipeline is committed.
- Loader: SpiderFuser as a mode-local character (not a closet person) —
  `src/game/motion/spidey/character.js`.

### Phase 2 — mode shell
- DONE (skeleton): `src/game/motion/spidey/mode.js` — `?mode=spidey` parsing,
  attach/swing/release cycle over the ported math, cooldowns, style picker,
  web-line hook, proxy fallback when the character GLB is absent. Unit tests
  green; gate re-run after the hook: 1084/1084 (1058 baseline + 26 new).
- DONE (entry applied, owner approval 2026-12-19): the `src/main.js` boot
  hook + the pause card's Spider switch (menu entry decision + rationale in
  `MODE-ENTRY.md`); per-tick web glue and scaffold attach point in
  `attach.js`; the applied move now eases in through the decompile's
  moveBlend (reconstruction note 4). Unit tests pin the input split, the
  address flip, the scaffold bounds, the menu surface and a full
  attach→swing→release→chain tick loop.
- Movement engine part 1: grounded locomotion + jump/fall on the swingverse
  city collision, using `params.json` speeds/jump/gravity-falloff, driving the
  converted clips. Own actor root — no changes to `motor.js`.

### Phase 3 — swing engine (the signature work)
- DONE (3a, the attach): the real grapple search — `grapple.js` finds the
  web on the city's own collision (building-top corners = the
  `FuserGrapplePoint` reconstruction), gated by the serialized
  `grappleSearch` ring, aimed by the held view, occlusion-cast within the
  `webSearchCount` budget; the real ground numbers (rope-clearance rule, arc
  floor) ride every tick. The scaffold is retired, replaced not refined.
- DONE (3b, the character): `character.js` loads the owner-local skinned
  GLB (anim GLB first, rig fallback, honest proxy) and drives the converted
  clips — style clips while attached, the serialized `SwingEnd*` table on
  release, Idle/Sprint/Fall/Land mirroring the shared motor. The shared
  actor stands down when the GLB reports present. Loader probe on the real
  asset: 246 usable actions, full drive cycle, 49-bone rig — recorded in
  TESTING.md.
- Web-line rendering on the fiber system's rendering approach (own module,
  no edits to `fiber/webs.js`) — next.
- DONE (3c, the facing): the character root slerps onto the arc's target —
  `LookRotation(ropeDir off the tangent, ropeDir) * roll(gain * 45 deg)` at
  `moveBlend * 7 * dt`, verbatim from UpdateSwing + SwingMechanism; no
  first-tick snap (the moveBlend ramp gates it, like the position's).
- 13 styles via `styles.json` (random pick, hand-IK, swap, mirror) — the
  picker runs; hand-IK dressing lands with the locomotion work.
- Swing ends: `SwingEnd*` selection by `fallType`/`mirror` — the serialized
  ends tables drive the release clip (3b); fallType/mirror dressing lands
  with locomotion.

### Phase 4 — traversal extras
- Glide (wingsuit layer 2), wall crawl/eject/run, zip-to-point
  (`PointLaunch` constants), wall crash recovery.

### Phase 5 — multiplayer (contract-changing, separate approval)
- Additive wire fields: mode/character id + animation state id + swing phase.
- Crowd actors render SpiderFuser ghosts via the same converted clips.
- Requires owner approval per WORKFLOW level 3 before implementation.

## Testing
- Gate: `npm run test:activity` after every phase (baseline 1058 green).
- New unit tests: swing math (parabola clamping, pendulum timing, style picker
  determinism), clip catalog integrity, mode param parsing.
- Browser pass: asset-blocked until Phase 1 completes; per TESTING.md report
  command/env/date/result honestly.

## IP posture
Private study project. Nothing from SpideyReverseEng (assets, decrypted
bundles, textures) is published: generated `data/*.json` hold only parameter
values and clip metadata, no game art. Public deployment of the mode is out of
scope without replacing assets.
