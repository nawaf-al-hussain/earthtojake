// attach.js — the web aim, and the per-tick glue the applied main.js hook
// runs. The scaffold point is gone: the attach point is the real search's
// (grapple.js) — building-top corners on the city's own collision, gated by
// the serialized grappleSearch bounds and the occlusion cast. PLAN.md's rule
// ("replaced by the search, not refined") is carried out here.
//
// What remains of the scaffold is the contract around the search:
//
//   - viewForward: the view's horizontal forward, read from the camera world
//     basis the way main.js travel() already reads it (forward = -Z column).
//     It aims the search.
//   - chordFromAnchor: the tether plane's forward at attach — horizontal unit
//     from the anchor toward the player, so the arc's near end sits behind the
//     player and the swing carries them through the anchor's underside and up
//     the far side. This is the reconstruction of the original's tether
//     orientation (StartSwingMechanism faces the anchor plane; the transform
//     itself lives in the controller, unseen in the dump).
//   - createWebHook: the per-tick glue. Each held tick it asks the search for
//     an anchor, feeds the mode the found point with the real ground numbers,
//     sets the tether plane at the attach, and returns the input the shared
//     motor step sees (spideyInputSplit). No found anchor and no attach: the
//     mode stays idle, exactly as the original does over open water.
//
// The tether plane is fixed at attach in the original, and the math's steer
// yaw bounds the deviation inside it. Phase 3 rotates the tether with the
// steer yaw; the skeleton keeps the plane.

import { spideyInputSplit } from './mode.js'
import { findWebAnchor, groundAt } from './grapple.js'
import { TUNE } from './swing-math.js'

// Whether the body is IN the water right now: the motor's water read answers
// the surface level whenever the column below is a water region (a dock
// stands over water with water set and immersion 0), and immersion carries
// how far under the surface the root sits. Only a positive immersion is the
// swim — and the swim ends the swing: the arc dragged the swimmer through
// the sea at the arc's own speed (the motor's swim held the root at the
// surface while the arc kept pulling horizontally), and a cast offered from
// the water re-attached a swimmer to a pier rim 3 m up and swung them from
// it. The water absorbs the release instead — the swim's own entry (the
// plunge and the drag) takes the arc's speed out of the body.
function immersed(action) {
  return !!action && action.water != null && (action.immersion ?? 0) > 0
}

// (The motor's own fly branch stands its velocity-facing down while this
// sync's report is live — see motor.js's web gate: the arc owns the body's
// facing while it holds the root, and the ease below is the decompile's own
// slerp weight. Without the stand-down the two fought every tick — the
// motor's face() pulled the yaw onto the arc's velocity at 23/s (flipping at
// every backswing) while this ease ran 7/s, and the velocity pull won
// (measured mean facing error 97°).)

// The view's horizontal forward, unit length, y flattened. A camera looking
// straight down still yields a finite direction: the fallback is the world's
// default view forward (-Z), three's own for an unturned camera.
export function viewForward(camera) {
  const e = camera.matrixWorld.elements
  // `|| 0` folds the negated zero element to plain 0 (a camera axis at rest);
  // a real component is never falsy, and NaN falls through the length check.
  const fx = -e[8] || 0, fz = -e[10] || 0
  const l = Math.hypot(fx, fz)
  if (!Number.isFinite(l) || l <= 1e-6) return { x: 0, y: 0, z: -1 }
  return { x: fx / l, y: 0, z: fz / l }
}

// The tether plane's forward at attach: horizontal unit from the anchor
// toward the player. The arc's parameter runs 0 at anchor+fwd*rope (the
// player's own side) toward 1 at the far end, so the initial phase lands
// near the player and the phase's advance carries them through the anchor's
// underside — a forward swing, whichever way the view looked at the ask.
export function chordFromAnchor(playerPos, anchor) {
  const dx = playerPos.x - anchor.x, dz = playerPos.z - anchor.z
  const l = Math.hypot(dx, dz)
  if (!Number.isFinite(l) || l <= 1e-6) return { x: 0, y: 0, z: -1 }
  return { x: dx / l, y: 0, z: dz / l }
}

// The per-tick web hook, built once per mode and called each fixed step
// before the shared motor step. Takes the raw player input, the step time and
// the view, runs the mode's fixedStep with what this tick's search found, and
// returns the input the shared motor step sees (spideyInputSplit): the swing
// input stripped always, everything neutral while the web holds the root.
// `motor` is the shared motor object (position, street, yaw, action) — the
// same one main.js reads for the root.
//
// Stage 1.5: the hook keeps the mode's last swing event on the mode
// (`mode.lastEvent`: tension, phase and, on a release, the launch force
// FinalForce computed — until now it was computed and dropped, so a release
// fell dead), and answers the swing's side, so the post-step surface sync
// (createSwingSync below) can report the swing to the game's shared action
// surface. Without it the arc moves the root while the motor reports air —
// the animator, the web spool and the reach layer never see a swing.
export function createWebHook(mode, search = findWebAnchor) {
  let aim = null   // where the view points at the ask: the web goes there
  let chord = null // the tether plane's forward, set at the attach
  return function webTick(input, dt, time, camera, motor) {
    const position = motor.position
    let stepped = false
    let event = null
    if (!mode.attached) {
      if (input.grip && !immersed(motor.action)) {
        // The ask: aim once per hold, search the city each tick — the player
        // moves under a held web, and the found anchor may change with them;
        // the mode's cooldown says not yet by returning 'idle', and the aim
        // stands for the next tick so a held swing chains through it.
        aim ??= viewForward(camera)
        const found = search({
          geo: mode.geo, position, aim, street: motor.street,
        })
        event = mode.fixedStep(dt, found ? {
          time,
          webPoint: found.anchor,
          groundHeight: found.heightAbove,
          roadHeight: found.ground,
          action: motor.action, speed: motor.runSpeed, yaw: motor.yaw,
          vy: motor.velocity?.y,
        } : {
          time,
          action: motor.action, speed: motor.runSpeed, yaw: motor.yaw,
          vy: motor.velocity?.y,
        })
        stepped = mode.attached
        if (mode.attached) chord = chordFromAnchor(position, found.anchor)
      } else {
        aim = null
        // idle: the mode advances nothing, but the character still mirrors
        // the shared motor's state (Idle/Sprint/air) for the player it rides
        // — and the swim holds this branch too: the aim drops, so the cast
        // that follows the swim's own jump re-aims fresh.
        event = mode.fixedStep(dt, {
          time,
          action: motor.action, speed: motor.runSpeed, yaw: motor.yaw,
          vy: motor.velocity?.y,
        })
      }
    }
    if (mode.attached && !stepped) {
      // Steering: the movement input turned into the world by the view's
      // own basis (the columns travel() reads). The math normalizes the
      // direction and clamps the magnitude itself.
      const e = camera.matrixWorld.elements
      const fx = -e[8], fz = -e[10], rx = e[0], rz = e[2]
      const fl = Math.hypot(fx, fz) || 1, rl = Math.hypot(rx, rz) || 1
      const mag = Math.hypot(input.x, input.y)
      const dir = {
        x: (rx / rl) * input.x + (fx / fl) * input.y,
        y: 0,
        z: (rz / rl) * input.x + (fz / fl) * input.y,
      }
      // The arc's soft floor rides the ground under the player as the swing
      // travels over it (reconstruction note 3: the city collision feeds the
      // real road height now). Over open water with nothing below the floor
      // reads -Infinity and the math's comparison simply never lifts.
      const g = groundAt(mode.geo, position, motor.street)
      event = mode.fixedStep(dt, {
        time, tetherFwd: chord, inputDir: dir, inputMag: mag,
        jumpCharge: 0, roadHeight: g.groundY, groundHeight: g.heightAbove,
        action: motor.action, speed: motor.runSpeed, yaw: motor.yaw,
        vy: motor.velocity?.y,
        // In the water, the swing is over: the mode's own release branch
        // pays the launch, the report goes, and the swim takes the body
        // from here (the water absorbs the speed — water.js's entry).
        forceRelease: immersed(motor.action),
      })
      if (event && event.event === 'release') chord = null
    }
    // The swing event rides the mode for the surface sync (and, on a
    // release, the launch force that FinalForce paid for).
    mode.lastEvent = event
    return spideyInputSplit(input, mode.attached).input
  }
}

// ---------------------------------------------------------------------------
// The swing surface sync (Stage 1.5). Runs once per fixed step, AFTER the
// shared motor step, and reports the mode's swing on the motor's own action
// — through `action.web`, a field the motor never reads. The classic motor
// reports its swings with action.mode/anchor/hand/tension and drives its own
// pendulum from those same fields; the SpiderFuser arc owns the root
// instead, so the motor's own fields must stay untouched (an anchor written
// on the action would wake the motor's rope code next tick and fight the
// arc). Every consumer of the swing that is not the motor itself — the
// Spider-Man animator and its controller, the reach layer, the web spool,
// the listen() wire — reads `action.web` first and the classic fields when
// it is absent. The one-tick delay (written after the step, read during the
// next step's animate) is a single 1/60 s frame; the arc itself moves every
// tick either way.
//
// The sync also keeps the motor's velocity honest: while the arc holds the
// root it writes the measured per-tick travel back into motor.velocity, so
// the neutral motor integrates the SAME motion the arc produces instead of
// compounding its own stale velocity with gravity — the two drivers had been
// fighting for the same position (the release then fell dead on the stale
// vector, and the arc's launch was computed and discarded).
//
// `hand` answers which fist holds the line, by the classic strand's own
// geometric rule (strand.attach signs it from which side of the course the
// anchor falls on: cross(course, toAnchor).z > 0 → 1, the body's left).
export function createSwingSync(mode) {
  const last = { x: 0, y: 0, z: 0, has: false, attached: false }
  return function sync(motor, dt) {
    const pos = motor.position
    const attached = !!mode.attached && !!mode.web.anchor
    if (attached) {
      // The arc's velocity: the whole tick's travel (the arc's move plus
      // whatever the neutral motor added) over the step. Finite or nothing.
      if (last.has && dt > 0) {
        const vx = (pos.x - last.x) / dt, vy = (pos.y - last.y) / dt, vz = (pos.z - last.z) / dt
        if (Number.isFinite(vx + vy + vz) && Math.hypot(vx, vy, vz) < 130) {
          motor.velocity.set(vx, vy, vz)
        }
      }
      const a = mode.web.anchor
      const ev = mode.lastEvent
      // The side: the classic rule (strand.attach — (course × toAnchor).y > 0
      // is the body's LEFT, hand 1) on the measured travel direction; before
      // any travel is known, on the body's own facing. The game's yaw
      // convention is forward = (sin yaw, cos yaw) — the shared motor's face()
      // turns yaw toward atan2(x, z) of where it goes — so the fallback reads
      // the same fields that face() writes.
      const vx = motor.velocity.x, vz = motor.velocity.z
      const sp = Math.hypot(vx, vz)
      const fx = Math.sin(motor.yaw ?? 0), fz = Math.cos(motor.yaw ?? 0)
      const cx = sp > .5 ? vx / sp : fx, cz = sp > .5 ? vz / sp : fz
      const ax = a.x - pos.x, az = a.z - pos.z
      const side = (cz * ax - cx * az) > 0 ? 1 : -1
      motor.action.web = {
        anchor: { x: a.x, y: a.y, z: a.z },
        hand: side,
        tension: Math.min(1, Math.max(0, ev?.tension ?? 0)),
        phase: ev && ev.phase != null ? ev.phase : null,
      }
      // The arc's facing rides the shared yaw. play.js paints the shared
      // actor at motor.yaw every frame, and the motor's own face() — which
      // runs during the step — chases the arc's VELOCITY through the
      // backswing: the pendulum reverses it twice per arc, so the body spun
      // 180° at each return swing (measured: yaw 5.05 → 3.42 → 0.66 → 2.87
      // through one ride) while the mode's intended facing never reached it
      // — the mode slerps its own GLB root only. This ease is that slerp on
      // the field the game's convention reads: the same target the mode
      // builds (the swing event's facing, rope projected off the tangent),
      // the same weight (moveBlend * 7 * dt), the short way round the
      // circle. After a release the motor's face(v) converges on the launch
      // direction on its own.
      const facing = ev?.facing
      if (facing && Number.isFinite(facing.x + facing.z) && dt > 0) {
        const target = Math.atan2(facing.x, facing.z)
        const err = Math.atan2(Math.sin(target - motor.yaw), Math.cos(target - motor.yaw))
        const w = Math.min(1, (mode.state?.moveBlend ?? 1) * TUNE.rotSlerpScale * dt)
        motor.yaw += err * w
      }
    } else {
      // Off the arc: the report goes. A release hands the launch in — the
      // motor takes the exit velocity the arc paid for, and the controller
      // (seeing the report gone) plays the release clip on its own state.
      if (last.attached && mode.lastEvent && mode.lastEvent.event === 'release' && mode.lastEvent.launch) {
        const l = mode.lastEvent.launch
        if (Number.isFinite(l.x + l.y + l.z)) motor.velocity.set(l.x, l.y, l.z)
      }
      motor.action.web = null
    }
    last.x = pos.x; last.y = pos.y; last.z = pos.z
    last.has = true
    last.attached = attached
  }
}

export default { viewForward, chordFromAnchor, createWebHook, createSwingSync }
