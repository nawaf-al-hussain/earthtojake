# Spider-Man animation system — compatibility report and plan

The asset study behind `feature/character-animation-system`. Written before
implementation, from reading the code on `foundation/agent-onboarding` and
inspecting the supplied archive (`Mobile - The Amazing Spider-Man 2 - Playable
Characters - Spider-Man.zip`: `spiderman-animations.gltf` + `.bin`,
`spiderman.dae`, `spiderman_d/n/s.png`) with offline tooling. Everything below
was verified; nothing is assumed.

## 1. The current character architecture

- **Model.** The player is a skinned glTF: a Renderpeople scan (`Carla.glb`,
  built by `scripts/rig.py` from licensed FBX archives — never in the
  repository), meshopt-compressed into `out/pack.bin` by `scripts/pack.mjs`,
  which validates the rig (one mesh, one image, a `Walk` animation,
  `EXT_meshopt_compression`). Other people (Tam, Nia, Kai) ride the same
  skeleton through their own packs (`out/people/*.bin` → `src/load.js`
  `person()`); the wire's 2-bit `person` field indexes
  `looks.person = ['rook','tam','nia','kai']` and is full.
- **Rig.** Renderpeople naming (`hip`, `spine_01..03`, `upperarm_l`, …),
  bind space in millimetres, feet on the floor, forward +Z
  (`src/player/index.js`). The rendered body is not the scan itself: garments,
  hair and shoes are *sewn* onto those named bones by `src/player/` (atelier,
  cut, tailor, figure, hair, shoes) with skin weights by name.
- **Animation.** Entirely procedural. `src/player/movement.js` (1,306 lines)
  and `acrobat.js` solve poses every tick from the motor's action: IK legs
  calibrated per stride, swing, wall, vault, landings, dances, held poses
  (`cadence.js`). `src/player/phases.js` is the one bridge that turns the
  motor's `{mode, move, moveAge, velocity, …}` into which solver set draws.
  No `AnimationMixer` exists anywhere in the runtime; the packed `Walk` clip
  is validated but never played.
- **Movement.** `src/game/motor.js` owns position/velocity authoritatively
  (modes `ground air swing wall vault swim jump land`; gait anchors walk
  2.55, jog 7.6, sprint 17.4 m/s). `play.js` copies position and yaw onto the
  figure's root each tick; animation never moves the player.
- **Multiplayer.** `src/crowd/wire.js` carries mode, move, moveAge, age,
  velocity, yaw, fall-time/touchdown, impact, clearance, dive/windup/wet,
  tension, hand + anchor, wall yaw at 20 Hz — 21/29 bytes. `trace.js`
  interpolates a motor-shaped action from those states; `crowd/actors.js`
  renders the nearest others with the *same* solvers (`movement`,
  `hairSpring`, `poseHold`, `director`) fed by that action, pooled per person,
  throttled by on-screen size (`paces`). Farther players are light figures
  posed from frames recorded off the player's rig (`crowd/poses.js` — Carla
  joint names).

**Consequence.** Local and remote characters share animation behavior by
construction: one solver stack, one action shape. Any replacement must keep
that property, or draw locals and remotes differently.

## 2. The supplied model and rig

Verified by parsing the glTF and its binary buffer:

- glTF 2.0, generator "Rhino iOS BDAE exporter"; the 13,832,292-byte `.bin`
  resolves exactly.
- **Rig:** one skin, **54 joints** in 3ds Max Biped naming (`Bip001_Pelvis`,
  `Bip001_Spine[1,2]`, `Bip001_L/R_Clavicle/UpperArm/ForeTwist/Hand/Finger*`,
  `Thigh/Calf/Foot/Toe0`) plus the `Bip001` root whose translation carries the
  body's vertical motion (crouches, landings). Clips also target non-skinned
  helpers (`Bip001_Footsteps`, `Bip001_L/R_Forearm`, `camerapoint`,
  `enemy_point01`, `Point_GroundFight_f6`) — droppable, 183 → 165 channels a
  clip. **This rig shares nothing with the Renderpeople rig**: different
  names, rest pose, proportions, and the node hierarchy lives in a rotated
  auxiliary space (root −90° X, 0.01 scale) that the bind matrices undo; the
  skinned mesh itself is upright, Y-up, metres, 1.84 m tall, feet at origin.
- **Clips:** 403, each animating all 61 nodes; durations 0.067–5.533 s.
  **In-place**: the pelvis translation never nets anywhere (≤ 2 cm), so no
  root motion fights the motor or the interpolation. Loop clips return to
  their first rotation on every track (61/61 verified for idle, walk, run,
  crouch_basic, wall_idle/walk/run, swing_basic_idle/headdown, swing_dive,
  jump_from_idle_high); one-shots do not, as expected.
- **Materials:** one material, one diffuse texture (`spiderman_d.png`,
  external URI — must be embedded for the pack). The normal and specular PNGs
  in the archive are not referenced by the glTF.
- All 25 clip names the task lists exist, with the durations recorded in the
  clip table below.

## 3. Compatibility verdict

The supplied rig cannot drive the existing character, and the existing
character cannot wear these clips:

1. Retargeting 403 clips from a Biped game rig onto the Renderpeople rig
   means rest-pose and proportion correction for every joint — the kind of
   work `scripts/rig.py` does in Blender for *one* captured walk. Without
   Blender here, and with the game's own silhouettes at stake (garments are
   measured against Carla's body in millimetres), the result would be
   distorted; the task forbids forcing rigs together.
2. The procedural solvers own every bone, every tick. A clip layer under them
   would fight for the same transforms; above them it would replace the
   terrain-adaptive IK that makes the current character feel right.
3. The supplied model *with its own rig* is self-consistent: its clips
   deformed its own mesh correctly by construction, in place, at gameplay
   scale, without touching the coordinate system.

**Decision:** integrate the supplied Spider-Man as the game's own character
(the `rook` slot) *with his own skeleton and a clip-driven animation state
machine*, and keep the procedural Carla character as the automatic fallback
whenever the Spider-Man pack is absent (asset-blocked environments, capture
builds). This is not a mere model swap: the deliverable is the controller,
its transition rules, and multiplayer state derivation.

## 4. Recommended integration approach

- **Assets.** `scripts/spider.mjs` reads the archive's files from
  `out/scans/spiderman/` (never committed — see licensing), keeps only the
  ~24 clips the state machine uses, drops non-skinned helper channels, embeds
  the diffuse texture, meshopt-compresses, and writes
  `out/people/spider.bin` in the existing person-pack container. The build
  then serves it exactly like a person pack (`vite.config.js` already splits
  every `out/people/*.bin`), so `src/load.js person('spider')` works with no
  delivery changes and no new network shapes.
- **Runtime.** New `src/player/spider/`:
  - `clips.js` — the clip table (state → clip name, loop, native pace,
    crossfade), with the verified durations.
  - `controller.js` — the state machine. Pure logic over an
    `{mode, move, moveAge, velocity, windup, dive, touchdown, impact, tension,
    hand}` action plus a speed: it decides the state, applies speed
    thresholds with hysteresis, prevents restarts, completes one-shots, and
    falls back through a chain when a clip is missing. No three.js import —
    unit-testable in Node like `room.js` is.
  - `index.js` — the three.js binding: parse the pack, build the mixer, apply
    the controller's decisions as crossfaded clip actions, track wrists/feet
    for the web lines and sounds, and expose the same player surface
    `play.js`, `fiber.js`, the sound and the renderer already consume
    (`root, update, feet, wrists, pace, pattern, wear…`), with dancing a
    no-op.
- **Local player.** `main.js` loads `person('spider')` once when the pack
  exists (not in capture builds, which must stay deterministic) and hands it
  to `play(ctx, asset, {id:'rook', asset, look:{}})`. `play.js` `build()`
  picks `makeSpiderPlayer` for assets whose skeleton is a Biped
  (`Bip001_Pelvis` bone). The motor keeps every authority it has.
- **Remote players.** `castOf(0)` builds remote rooks through the same
  `castLater('rook')` path, so remotes get the spider pattern too; each
  pooled character runs its own controller fed by the same `trace.js` action
  the solvers get today. Identical derivation, no protocol change.
- **Light figures (distant players, and all figures on phones)** are
  Spider-Man's own: the same recorded-stance pipeline every person uses,
  fed by stances sampled from his clips (`scripts/spider.mjs` emits
  `src/player/spider/stances.js` — the crowd picker's exact clip layout,
  the wall's baked 87° wall pitch stood back upright), retargeted through
  the alias layer `fit()` gained for the Biped's names, coloured by the
  suit's own map (the figures' tones stay white and unused, so no
  per-vertex derivative of the commercial texture is committed). Verified
  rendering three figures in headless Chromium; the pose-scale calibration
  against the Biped's centimetre bone-local space is the one piece that
  still wants the in-game pass (asset-blocked) — the figures read
  crouched-low rather than full height until then.
- **Crouch is contextual, by decision.** The game has no crouch control:
  the only crouch-like state is `action.windup` — a visual cue the motor
  sets when the player holds sprint while standing on a roof, plus the
  perched hold (`move: perch`). The controller maps exactly those to the
  `crouch_basic` loop, which the wire already carries (`windup` bit,
  `perch` move), so remote players reproduce it. No crouch input, mode or
  protocol field was invented; a dedicated crouch mechanic is a gameplay
  decision for later.
- **Wire.** No fields, no messages, no sizes change. The 2-bit `person` field
  stays 4-wide; Spider-Man occupies the `rook` slot, so clients without the
  pack draw those players as the procedural character — the fallback is
  per-client and automatic.

### Clip table (v1; durations verified from the asset)

| State | Clip | Kind | Native pace |
| --- | --- | --- | --- |
| IDLE | `idle` 1.333 s | loop | — |
| WALK | `walk` 1.067 s | loop | ~2.0 m/s |
| RUN | `run` 0.6 s | loop | ~6.8 m/s |
| RUN STOP | `run_stop` 0.4 s | one-shot | — |
| CROUCH (windup/perch) | `crouch_basic` 1.333 s | loop | — |
| JUMP | `jump_from_idle_start` 0.4 s / `jump_from_run_start` 0.567 s | one-shot | — |
| AIR rise | `jump_from_idle` / `jump_from_run` 0.2 s | one-shot, held | — |
| FALL | `jump_from_idle_high` 0.667 s | loop | — |
| DIVE | `swing_dive` 0.933 s | loop | — |
| LAND | `parkour_land_small` / `parkour_land_big` 0.733 s | one-shot | — |
| VAULT | `jump_over_obstacle1` 1.133 s | one-shot | — |
| WALL enter / hold / run / leave | `idle_to_wall_idle` 0.333 s / `wall_idle` 2.0 s / `wall_run` 0.533 s / `wall_move_to_ground` 0.6 s | one/loop/loop/one | ~6.0 m/s |
| SWING start / loop / headdown / exit | `swing_start_basic` 0.733 s / `swing_basic_idle` 0.667 s / `swing_basic_headdown` 1.0 s / `swing_quit` 1.433 s | one/loop/loop/one | — |
| WEB ZIP | `grapple_to_run` 1.033 s | one-shot | — |

No swimming clips exist in the library; SWIM falls back to the idle loop
(documented limitation). Native paces are estimates to calibrate against the
game's gait anchors in the preview.

## 5. Required code changes

1. `scripts/spider.mjs` (new) — pack builder with rig/clip validation.
2. `src/player/spider/{clips,controller,index}.js` (new) — table, state
   machine, three.js driver + player factory.
3. `src/game/play.js` — build() branches on the asset's rig; everything else
   untouched.
4. `src/main.js` — load the spider pack once (skip in capture builds), hand
   it to `play()` as the rook slot; the crowd's `castOf(0)` inherits it.
5. `src/crowd/actors.js` — a spider branch in `make()`: per-character
   controller + mixer instead of the procedural solvers, same throttling and
   pooling.
6. `test/spider-controller.test.mjs` (new) — state selection, transitions,
   hysteresis, one-shot completion, restart suppression, missing-clip
   fallback, remote-state derivation, cleanup.
7. `tools/spider/preview.html` + `scripts/spider_preview.mjs` (new) —
   development-only clip preview; not part of the game build.
8. Docs: this file, `docs/STATUS.md`, `docs/ARCHITECTURE.md`,
   `docs/DEVELOPMENT.md`, `docs/agents/TESTING.md`.

## 6. Asset licensing and deployment limits

The archive is ripped from Gameloft's *The Amazing Spider-Man 2* mobile game;
the character and animations are copyrighted (Gameloft/Marvel). Like the
Renderpeople archives, the files stay **out of the repository**: the builder
reads them from `out/scans/spiderman/`, `.gitignore` covers `out/`, and only
the pipeline and code are committed. Any deployment of a build containing
this pack is the owner's decision and risk; the README's IP notice applies
with full force here. The pack should not ship to a public site without
replacing the assets.

## 7. Blockers and limits

- Full `vite build` and the browser E2E suite remain blocked on
  `out/scans/Carla.glb` (pre-existing; see `docs/build/PRODUCTION-BUILD.md`).
  The Spider-Man pack itself builds without Blender — the pipeline is pure
  glTF-transform. The preview runs standalone.
- Facing direction of the supplied mesh is verified visually in the
  preview: the model faces +Z, the game's own convention — no correction
  baked, none needed.
- Light figures render and place correctly, but their pose-scale
  calibration against the Biped's centimetre bone-local space is the one
  piece that wants the in-game pass: they read crouched-low rather than
  full height until tuned where the game can be seen.
- The wall clips bake the engine's wall pitch (~87°, measured with
  `scripts/spider_root_orientation.mjs`). The figures' wall stance is stood
  back upright; the full character plays the pitch as captured, which reads
  right only when the motor's facing agrees with the wall — verify and, if
  needed, steer with the wire's wall yaw during the in-game pass.
- The takeoff clips carry a baked half-metre forward lunge (measured); the
  motor's own motion dominates the half-second it plays, so it was left in.
- Outfit switching is a no-op on Spider-Man (one suit); rope dye, name and
  chat work as before. The figures' rope hand is read from the shared
  recorded poses (the procedural rig's), an approximation at figure
  distance.
- The generated `stances.js` (22 joints × 59 frames of positions) is a
  small transform dataset derived from the commercial clips, committed so
  the crowd can run without the archive; the archive itself, the pack and
  the textures never enter the repository.

## 8. The hybrid animation policy (2026-12-18)

The second pass refines what plays, per state, instead of playing the whole
library. The policy, decided with the owner:

| State | Source |
| --- | --- |
| idle | the original clip, with the game's own hand layer over it |
| walk, run, jump, takeoff | the original clips |
| fall, dive (in the air) | the original clips |
| swinging, the catch, the dive on the line, the release | the game's own procedural rig (bridge.js) |
| landing | the original rolling landing, by the engine's own impact gate |
| zip, wall, vault, crouch, swim | unchanged from the first pass |

### Why the original idle could not be kept whole

The idle deformation was diagnosed bone by bone, with the clip probed at
forty samples over its loop (`scripts/spider_idle_probe.mjs`): the raw
channels are kinematically sound — no stretch, no jumps, the pelvis breathes
0.898..0.913 m — and the packed file decodes to the same numbers through the
game's own meshopt decoder. The deformation is in the **finger channels**:
the exporter baked them as two-key constants in a controller convention
whose curl runs the wrong way about the phalanges' local axes, so the hands
render inside-out (verified in the preview by posing the finger bones ±30°
about local Z: the clip's own sign bends them backwards). The body of the
idle is kept; `scripts/spider.mjs` drops the finger channels
(2070 of them, every clip), and `src/player/spider/hands.js` poses the
fingers — a relaxed hand off the web, a fist on it — since nothing else
writes those bones any more.

### The swing bridge

`src/player/spider/bridge.js` shadows the game's own procedural rig — the
scene character's skeleton, cloned, driven by `movement()` and `acrobat()`
with the same action the clips read (the motor's locally, trace.js's rebuilt
shape remotely) — and while a pose state holds Spider-Man his own Biped
bones are retargeted onto it: each game-rig joint's turn carried to the
Biped bone that answers it, corrected by the two rigs' rest frames
(`restWorlds`), blended in with the state's fade and out through the
release, so no clip and no pose ever fight for a bone. The wire's two-bit
hand field is clamped to a side (±1) on Spider-Man's side of the wire; the
shared action is never touched. Without the scene rig — a pack-only build —
`spiderController({pose:false})` walks the original swing clips exactly as
any missing asset would, and the controller tests cover both paths.

Two orderings bit during the build, both recorded here because they will
bite again: a skin lists its joints in any order, so both the shadow's
clone and `restWorlds` walk parents-first recursively, and the controller's
decision must read the state's entry *after* the pick, or a state that
changed this frame plays the previous state's loop flag.

### What is still approximated

- The hips' place is not retargeted yet (rotations only): the swing's draw
  under tension lives in the game rig's hip position, and the Biped pelvis
  rides its bind. The pose reads right; the depth of the draw is the gap.
- The low-tier figures still pose the swing from the stances sampled off
  the original swing clip (the LOD the phones see); re-sampling them from
  the bridge is the follow-up.
- The `arm()` convention: the game rig's beats were authored for Carla's
  rest frames; the correction carries the turns, and the preview reads the
  pose right, but the in-game two-client pass is the next checkpoint.
