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
- Next: port `Parabola3D` + `SwingMechanism` from the decompiled C bodies into
  `src/game/motion/spidey/swing-math.js`, with unit tests against hand-computed
  curve samples.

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
- Clip conversion: Unity muscle/bone curves → Three.js `AnimationClip` on the
  Fuser rig (converter in `tools/spidey/convert_clips.py`).
- Loader: SpiderFuser as a mode-local character (not a closet person) —
  `src/game/motion/spidey/character.js`.

### Phase 2 — mode shell
- Mode entry: `?mode=spidey` URL param parsed where the start flow reads
  params; menu entry proposal documented (start surface is shared; minimal
  diff, owner-reviewed).
- Movement engine part 1: grounded locomotion + jump/fall on the swingverse
  city collision, using `params.json` speeds/jump/gravity-falloff, driving the
  converted clips. Own actor root — no changes to `motor.js`.

### Phase 3 — swing engine (the signature work)
- Web attach (raycast/point selection), pendulum phase + release into
  `Parabola3D` flight arc; curves from the decompiled bodies.
- 13 styles via `styles.json` (random pick, hand-IK, swap, mirror).
- Swing ends: `SwingEnd*` selection by `fallType`/`mirror`.
- Web-line rendering on the fiber system's rendering approach (own module,
  no edits to `fiber/webs.js`).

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
