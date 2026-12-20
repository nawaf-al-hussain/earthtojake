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
export function createWebHook(mode, search = findWebAnchor) {
  let aim = null   // where the view points at the ask: the web goes there
  let chord = null // the tether plane's forward, set at the attach
  return function webTick(input, dt, time, camera, motor) {
    const position = motor.position
    let stepped = false
    if (!mode.attached) {
      if (input.grip) {
        // The ask: aim once per hold, search the city each tick — the player
        // moves under a held web, and the found anchor may change with them;
        // the mode's cooldown says not yet by returning 'idle', and the aim
        // stands for the next tick so a held swing chains through it.
        aim ??= viewForward(camera)
        const found = search({
          geo: mode.geo, position, aim, street: motor.street,
        })
        mode.fixedStep(dt, found ? {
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
        mode.fixedStep(dt, {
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
      const r = mode.fixedStep(dt, {
        time, tetherFwd: chord, inputDir: dir, inputMag: mag,
        jumpCharge: 0, roadHeight: g.groundY, groundHeight: g.heightAbove,
        action: motor.action, speed: motor.runSpeed, yaw: motor.yaw,
        vy: motor.velocity?.y,
      })
      if (r.event === 'release') chord = null
    }
    return spideyInputSplit(input, mode.attached).input
  }
}

export default { viewForward, chordFromAnchor, createWebHook }
