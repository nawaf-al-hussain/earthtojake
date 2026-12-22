# The procedural animation system — how Swingverse animates without clips

Written 2026-12-21 for the rescue/analysis session, from a full read of
`src/player/` on the integrated line (`mp-port` @ `d2205e3`, which is
upstream's animation system plus our `spider/` and `native/` additions —
a diff of `upstream/main` confirms every other module is theirs). The
question it answers: what is this system, how does it work, what is it
made of, where is it fragile.

## 1. The one big idea

There is **no animation data anywhere in the original game**. No clip
files, no keyframes, no blend trees with authored curves. Every pose the
player's body takes — walking, sprinting, landing, swinging on a web,
diving, swimming, dancing, idling — is **computed each tick from math**,
by solvers that read what the physics motor says the body is doing and
pose an 88-joint skeleton directly. The only imported rig is Carla's
scan: a skinned mesh whose skeleton supplies bone names, rest lengths
and bind poses. Everything drawn on top of it — the coat, the denim, the
shoes, the hair, even the face's sculpt — is *cut procedurally* onto
that skeleton at load time (§8).

Three consequences follow, and the rest of this file is them unpacked:

- **The action contract is the whole API.** Solvers never see input
  state, collision or timing code; they see one object the motor hands
  over each tick (§3).
- **Because poses are formulas, style is code.** The game can decide
  *how fast to draw* the formulas' results like a film animator decides
  ones/twos/threes — a hand-authored drawing-rate system (flow.js +
  cadence.js, §7) with no equivalent in a clip-based engine.
- **Because there are no clips to ship, adding a character means
  retargeting, not authoring.** That is what `spider/bridge.js` does:
  Spider-Man moves with the game's own solvers through a live conjugation
  onto Biped bones (§10).

## 2. Module map (sizes in lines, all upstream unless marked ours)

| Module | Lines | Role |
| --- | --- | --- |
| `movement.js` | 1308 | The ground master solver: gait, stride, legs, arms, face, landings |
| `acrobat.js` | 1568 | The air master solver: swing, zip, release, dive, wall, vault, climb |
| `phases.js` | 88 | The director: motor mode + move → the pose family that draws it |
| `cadence.js` | 107 | Animate on twos: hold drawings, keep contacts live |
| `flow.js` | 157 | The run-quality meter that picks ones/twos/threes |
| `performance.js` | 296 | Jump beats: which foot, which pose family, variation, chained jumps |
| `windup.js` | — | The pre-jump crouch with breathing; eyes lead, hips drop last |
| `balance.js` | 139 | Tightrope/cable frame; `footing`, `counterpoise`, `perch` |
| `bounded.js` | 258 | Post-solve collision: balls at shoes/hands/head vs the city's solids |
| `dance.js` | 438 | The dance system (beats, holds, travel) |
| `coast.js`, `descent.js`, `hang.js`, `tricks.js`, `swim.js`, `climb.js`, `edge.js` | — | Air-state sub-poses: coasting tracks, fall, between-lines shapes, flips, swim strokes, wall contacts, ledges |
| `atelier.js` | 168 | The cutting table: recover metric bind space; pattern API; `sew`/`finish` |
| `cut.js` + `cut-worker.js` | 112+ | The figure cut, on-page or in a worker (`away()`) |
| `figure.js` | 125 | Re-cut the scan: face sculpt, hands, body silhouette |
| `tailor.js` | 516 | The coat (cloth), cuff spools → wrist sockets |
| `shoes.js` 440, `denim.js` 168, `hair.js` 332, `wardrobe.js` 164, `wet.js` 145 | — | Cosmetic procedural geometry + recolour + droplets |
| `layers.js` | 458 | The figure's material/shader; reads the animation uniforms |
| `index.js` | 168 | `makePlayer`: assembly + the per-frame pipeline order |
| `spider/` (ours) | 1142 | Controller (pure state machine) + mixer driver + the bridge |
| `native/` (ours) | 38 | The native-person rig marker plumbing |

Gates: `move`, `poise`, `flow`, `hold`, `steady`, `turns`, `press`,
`dance`, `tricks`, `figure`, `cut`, `crowd-figure`, `spider-figures`,
`spider-animator`, `spider-controller`, `spidey-swing-math` tests.

## 3. The action contract

The motor (`src/game/motor.js`) publishes `motor.action`; `play.js`
ticks the actor with it every frame:

```js
actor.update(t, beat, motor.runSpeed, first, motor.action)
```

The action is a plain shape the wire can rebuild (`trace.js` rebuilds it
for remote players, which is why every field the solvers read matters).
Fields actually read by the solvers:

| Field | Meaning | Read by |
| --- | --- | --- |
| `mode` | `ground` / `land` / `jump` / `air` / `swing` / `swim` / `wall` / `vault` | everything |
| `velocity` | world-space velocity vector | flow, gait, swing styles |
| `move`, `moveAge` | named move (`zip`, `point`, `corner`, `launch`, `wallrun`, `perch`, `skid`, `roll`) and its age | director, flow |
| `age`, `impact` | state age; landing impact m/s | landing styles, sink curves |
| `anchor`, `hand`, `tension`, `hoist`, `catchAge` | the web line: its point, which hand, load, one-arm flag, catch moment | swing poses, poseHold scopes |
| `windup` | jump held, crouch wanted | windup.js |
| `runWall` | wall normal while wall-running | acrobat `wallrun()` |
| `clearance`, `releaseQuality` | air under the feet; motor's release grade | flow credits |
| `beam`, `beamAxis` | the cable frame when on a wire | balance.js |
| `sample(x,z)` | ground query (function — does not cross the wire) | per-shoe surface fitting |
| `grade`, `support` | controller's ground gradient; moving platform velocity | slope handling, train plants |

`phases.js` is the only place that interprets this: `moves` maps each
named move to the mode-family that draws it (zip → air, point/corner →
swing, roll → land…), each with a guard (`when`) so an out-of-place
name is dropped. Adding a new move is one table row plus a pose function
— the file's own comment says so. The director also owns two small
behaviour states: the perch (pulled to a point and left alone, she stays
crouched ready to spring) and the `?rehearse=zip` capture hook that plays
any move on demand for offline screenshots.

## 4. The per-frame pipeline, in order

From `index.js` `update()` — the order is load-bearing:

1. `direct(action, dt, reset)` — the director's view of the action.
2. `bounds.restore()` + `hold.restore()` — put back the last drawn pose;
   the solvers always run on their own output from last tick.
3. `animate(t, dt, speed, reset, action)` — **movement.js**, the whole
   ground/air body (below). It hands off to `acrobat`'s `fly()` when
   airborne, after the ground state finished its own bookkeeping.
4. `groove(dt, …)` — dance may take the whole figure over (G key).
5. `follow(dt, …)` — hair spring lags the head's motion.
6. `hold.apply(t, dt, …)` — **cadence**: possibly overwrite joints with
   the held drawing (§7), except the contact limbs.
7. `bounds.apply(...)` — last, so no pose pokes through walls; nothing
   feeds back into the solvers (restore() undoes it next tick).
8. `flow` uniform = smoothed velocity in the figure's local frame —
   this is what cloth/hair shaders lean against.
9. `wrists[]` — bone-weighted socket positions (`tailor.spool`) where
   the web line attaches.
10. `spray` — wet-system droplets when swimming or landing in water.

`movement.js`'s own `update` then runs: landing classification →
stunt selection (roll / three-point) → transition blends (`transition()`
snapshots bones and slerps them out with an eased remaining weight, and
`pushOff()` feeds the motor's takeoff impulse back through the planted
hip and toe) → skid/sink/catch-arm envelopes → gait → hip trajectory →
legs (stride, surface fit, IK) → spine/neck/head → arms + fingers →
uniforms (`look` = eyes, `motion` = the shader's body-state vector) →
stunts drawn → in-air → `fly(t, dt, …)` → feet/eyes world-space outputs
(also used by the shadow, the ink trail and footfall sounds).

## 5. Ground: what movement.js actually computes

- **World-space posing.** `skeleton()` decomposes the bind pose into
  per-joint `p/q` goals; `pose(name, worldQuat)` sets a joint's *world*
  rotation and derives the local quaternion from the parent's goal —
  solvers think in the world, bones store the local result. Unknown
  names leave a `window.__poseMiss` breadcrumb instead of throwing.
- **Legs as a real two-bone IK.** `leg.solve()` places the knee by the
  law of cosines (`along = (u²−l²+d²)/2d`) with a steerable bend axis
  (`kneeAxis`), then orients thigh/shin/foot/ball with basis frames. The
  toe's rotation centre is re-homed from the heel rig into the sneaker.
- **Foot contact is a model, not an anchor snap.** `roll()` is the
  shoe's rocker (heel bevel → forefoot roll) giving `dz`/`sole` offsets
  from ankle pitch; `pressure()` slides the support point under load.
  Stances are **world-space anchors** captured at toe-off from the
  actual trailing foot and velocity — so steps survive turns and
  platform drift (`action.support` adds the train's frame).
- **`stride()`** is the swing-phase arc: 11-point lift/reach curves
  (`runLift`/`dashLift`/`runReach`/`dashReach`) interpolated with a
  Hermite-ish `path()`; a sprint's surplus reach is folded into a
  backward shoe sweep instead of a pulled knee; the lead shoe starts the
  turn before the hips do.
- **`gait()`** turns speed into `pace/run/dash` (walk 2.55, run 7.6,
  top 17.4 m/s) and a cadence formula (cycles/s) that keeps double
  support in the fast walk and spends extra speed on flight time; the
  stride span is literally `speed / cadence`.
- **Surfaces.** `plane()/incline()` bend the step to the controller's
  ground gradient; `shoePlane()` fits each sole to the heel–toe chord,
  `tread()` places shoes on visible stair pans (17 cm rise) with
  continuous-collision commitment, `stepUp()` choreographs a curb with a
  leading/trailing foot duet, `onRoof()` keeps the sole flush and slides
  the support toward the hip when a turn outruns leg reach.
- **Arms and hands.** `arm()` composes clavicle/upper/fore/wrist arcs
  from drive (opposite the leg phase), flexion, breathing and steering;
  landing braces are per-style goals blended by `catchArm`; fingers curl
  per-digit with grip/run/move terms.
- **The face.** `attention()` is a timed 22.8 s loop: six sight marks
  (eyes lead, chin follows, brows trail), seven blinks, a glance/peek/
  settle layer, and a high-altitude mode where she picks a point below
  the eyeline with an `inhale` that reaches `uniforms.recognition` (the
  shader reads it as expression). Freedom dials down with move/run/dash/
  steer so fast movement narrows the gaze.
- **Landings.** `landingOf(impact, speed)` → `step`/`crouch`/`roll`/
  `three`; `contact()` converts impact into force/time/fold/depth per
  style; rolls run under the stride so the shoes are in step when the
  figure is handed back; a jump straight out of a hard landing uncoils
  from the compressed pose (`rebound`).

## 6. Air: what acrobat.js actually computes

`acrobat()` closes over rest lengths read from the bind rig, so reaches
can pass through the zenith without elbow flips. Its primitives —
`spine()` (twist distributed down the waist), `leg()`, `arm()`, `pull()`
(two-bone arm IK to an anchor) — are composed by state functions:

- **`swing()` (≈350 lines) is the centrepiece.** From the anchor's local
  direction, the body's velocity, the line's tension and the catch
  moment it computes ~20 pose angles in degrees, then **six named
  styles** re-author them: a fast low pendulum, knees-gather-then-kick,
  a running exchange under the strand, a shoulder-bank with hip
  unwind on release, the speed line laid out along the chord (family 5),
  and a lazy hang with soft knees (6) — the last two offered only
  off a line, never on the ground. Chained casts carry the last release's momentum
  into a bigger gesture; `corner` banks into the turn.
- `zip()/dash()` (the web-pull burst), `point()` arrival into the perch,
  `spring()` (perch launch), `wall()/wallrun()/vault()/plant()/ascend()`
  (wall family with a shop-sign reach), `release()/coast/descent/hang`
  (the between-lines shapes in `hang.js` are literal pose pairs — crest
  and descent — written in animator terms), `tumble()` and
  `threePoint()` (the landing stunts), `swim()` strokes, `flips` from
  `tricks.js` (drawn and heard only — the motor never learns of them, so
  races are identical with or without).

## 7. How it is drawn: flow + cadence (the film model)

`flow.js` keeps a 0→1 **run-quality meter** from the action stream:
speed and open air fill it, a corner taken on the line or a well-graded
release earns bonus, touchdowns and wall scrapes cost a share at once,
a wall met at speed or a hard fall is a **failure** that drops the rate
to threes and no longer. Hysteresis everywhere (rise at .5, fall at
.36, `WAIT`/`KEEP`, `SPARE` between stumbles, a peak state after 1.2 s
sustained). `cadence.js` then holds each *drawing* for `1/rate` of game
time — **24 / 12 / 8 poses a second** — while the root keeps its place
on the motor's path, so travel never stutters. A change of action always
keys a fresh drawing; the first `.07 s` of anything new plays on ones.
Hold scopes (`reach()`): `WHOLE` in air, `UPPER` on foot, `NONE` when a
hand or shoe must track a surface every frame — contact limbs never
slide. This entire layer is one shared object (`cadence.twos`,
`?twos=0` to compare), deliberately outside the solvers: "Nothing here
changes how she moves."

## 8. The geometry half: the cutting table

`atelier.cuttingTable(asset)` is the boundary that understands the
packed rig: Draco-style position normalisation, mesh scale, native bone
order — everything downstream speaks **millimetres in bind space**. Its
pattern API (`put/tri/panel/ellipsoid/cord/sew/finish`) builds new
geometry *onto the scan's own skeleton*: `cord()` parallel-transports
strips so piping and flyaway hairs don't flip at the zenith; `sew()`
welds normals across closed seams; `finish()` swaps the scan mesh for
the sewn `SkinnedMesh` bound to the original bones. `cut.js` runs
`figure()` (face sculpt — the eye socket becomes a dome for the painted
eye — hands keep the scan with finger-space marks, body silhouette
re-cut) → `tailor()` (coat) → `hair()` → `shoes()` → `cavities()`
(occlusion), either on-page or in a **worker** (`away()`, with
`model()/standIn()` array round-trips — this is the path the boot crash
came through: a pack the table could not recognise reached
`cuttingTable()`; `play.js` now stands unknown rigs down instead).

Wardrobe recolour is data, not textures: a `pigment` attribute carries
colour + paint group per vertex (`CLOTH/INK/METAL/FACE/DENIM/…`), so
`wear()` repaints the cut and `redye()` retunes the denim shader.

## 9. Sharing the system: multiplayer and the crowd

`makePlayer().pattern()` exports everything a second figure needs —
mesh, bones, bind, wrist sockets, uniforms, the skeleton's hang frame,
the colour cut — and `crowd/actors.js` gives **every remote player and
NPC their own bones animated by the same solvers**, fed by actions
rebuilt from the wire (`trace.js`). The joints hold on the same cadence;
one program per person is avoided by shared shader machinery. Two
nuances worth knowing: `action.sample` is a function and cannot cross
the wire, so remote figures get the coarse grade path rather than
per-shoe surface fitting; and `attention()`'s glance loop runs on `t`,
so everyone shares the clock (only the high-altitude branch varies, by
each arrival time).

## 10. The spidey composition (our line)

`spider/` adds a **clip layer and a retarget bridge beside the original
system, not instead of it**:

- `controller.js` — a pure, three-free state machine over the same
  action shape (walk/run lines with hysteresis, one-shots that hold,
  fallback chains in `clips.js`). Runs in Node tests unmodified.
- `animator.js` — one `AnimationMixer`; crossfade on decision change,
  gait loops paced to ground speed. With `pose:false` it is a complete
  pack-only fallback driver; with `pose:true` (default) pose-states
  start **no clip** and hand the bones to the bridge.
- `bridge.js` — the composition trick. A **shadow skeleton** runs the
  real `movement()` on the same action, and each solver pose is
  conjugated onto Spider-Man's Biped bones:
  `W_biped = B_bind × M × G_cal⁻¹ × W_game × M⁻¹`, where `M` is a
  two-axis frame map (limb axis + an anatomical reference: body-forward
  for vertical limbs, body-up for horizontal ones, pinning the free
  twist) and `G_cal` is the rest stance captured live on the first
  fully-weighted idle frame. Hip *positions* transfer too (gait sway,
  crouch drop, swing draw), scaled by the statures. At calibration the
  transfer is exact; away from it the same anatomical turn carries,
  twist included. Cost: one full character of solver time per
  Spider-Man — the shadow always runs, because the clip state machine
  must track the same action or entries would start from nowhere.

So the honest one-line summary of the whole repo's animation: **one
procedural solver stack draws everyone; the spidey line re-targets that
stack onto Biped bones and keeps clips as the fallback.**

## 11. Strengths, fragilities, extension points

**Strengths.** Zero animation assets to ship or load (packs stay tiny;
one reason the boot is fast). Style changes are code review, not
re-authoring: the drawing-rate layer, the swing styles and the flow
meter are independent of physics. Every character — local, remote, NPC —
shares one implementation, so fixes land everywhere at once. The action
contract makes the whole stack testable headless (the test list above
runs in Node without WebGL).

**Fragilities.** The rig assumptions are load-bearing: a skinned mesh
with a `root` bone, the expected joint names (`__poseMiss` instead of an
error), bind-space millimetres, the 88-joint layout — the boot crash of
2026-12-20/21 was exactly a stranger pack reaching the table. Fragile
constants are everywhere by design (gait, flow thresholds, sight-timing
tables), tuned as magic numbers with no data source. `attention()` and
the cadence share one clock across figures. The bridge doubles the
solver cost for Spider-Man and depends on the calibration frame (a
spawn straight into a swing would calibrate from an unweighted pose).
Remote figures lose `action.sample`, so their soles fit slopes coarser
than the local player's.

**Extension points.** New moves = one `moves` row + a pose function;
new surfaces = a `sample`-compatible query; new characters = `look` +
`pattern()` for the crowd, or a bridge alias table for foreign rigs;
new drawing styles = a flow credit/penalty line. The ideas in the
unmerged `anim/quick-wins-rebased` branch (fixed-step mixer,
stride calibration, procedural pose layer) are a third lineage: they
target the retired `prototype/` layout, so if wanted they should be
ported onto this stack, not merged.
