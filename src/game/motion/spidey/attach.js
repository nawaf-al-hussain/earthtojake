// attach.js — the web aim, and for now the scaffold attach point.
//
// What the real game does at an attach (UpdateSwing 0xbcb704, attach branch):
// grapple points are found in the world (FuserGrapplePoint.WebAttachPoint), a
// per-point progress rides toward the nearest one at grappleLerpRate 0.2 per
// frame, and the swing starts when the chosen point lies far enough from the
// player (a squared-distance gate against the camera pivot). None of that
// search exists yet — it is Phase 3 work on the city. What lives here is the
// contract around it, split honestly:
//
//   - viewForward: the view's horizontal forward, read from the camera world
//     basis the way main.js travel() already reads it (forward = -Z column).
//     It aims the scaffold web point.
//   - chordFromAnchor: the tether plane's forward at attach — horizontal unit
//     from the anchor toward the player, so the arc's near end sits behind the
//     player and the swing carries them through the anchor's underside and up
//     the far side. This is the reconstruction of the original's tether
//     orientation (StartSwingMechanism faces the anchor plane; the transform
//     itself lives in the controller, unseen in the dump). Phase 3 verifies
//     it against the grapple search.
//   - scaffoldWebPoint: SCAFFOLD. A point ahead of and above the player,
//     within the serialized search length, so the applied hook has a web to
//     offer while the grapple search is unbuilt. Replaced by the search, not
//     refined.
//   - createWebHook: the per-tick glue the applied main.js hook runs. Offers
//     a point while the swing input is held (the mode's own cooldown gates
//     the attach, so a held swing chains web to web as the original does),
//     aims it by the view, sets the tether plane at the attach, feeds the
//     swing its steering context, and returns the input the shared motor
//     step sees (spideyInputSplit).
//
// The tether plane is fixed at attach in the original, and the math's steer
// yaw bounds the deviation inside it. Phase 3 rotates the tether with the
// steer yaw; the skeleton keeps the plane.

import { spideyInputSplit } from './mode.js'

// Serialized grappleSearch.maxSearchLength — the longest rope the search may
// return, hence the longest point this file may hand out (DEFAULTS.ropeRef
// carries the same value into the math's weight reference).
const MAX_REACH = 75

// Where the scaffold hangs its web, relative to the player: ahead along the
// view's forward, above the hands. A rope of ~31.6 units — well inside the
// search length, long enough for the math's 8-unit ground clearance rule to
// shorten as it does at attach.
const SCAFFOLD_AHEAD = 18
const SCAFFOLD_RISE = 26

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

// The scaffold web point: ahead of and above the player along fwd, clamped
// to the search length the way a real find is. Finite for any finite player
// position; a degenerate fwd falls back to the view default.
export function scaffoldWebPoint(playerPos, fwd) {
  const f = fwd && Number.isFinite(fwd.x + fwd.z) && (fwd.x || fwd.z)
    ? fwd : { x: 0, z: -1 }
  const fl = Math.hypot(f.x, f.z) || 1
  const ux = f.x / fl, uz = f.z / fl
  const p = {
    x: playerPos.x + ux * SCAFFOLD_AHEAD,
    y: playerPos.y + SCAFFOLD_RISE,
    z: playerPos.z + uz * SCAFFOLD_AHEAD,
  }
  const d = Math.hypot(p.x - playerPos.x, p.y - playerPos.y, p.z - playerPos.z)
  if (d > MAX_REACH) {
    const k = MAX_REACH / d
    return { x: playerPos.x + (p.x - playerPos.x) * k, y: playerPos.y + (p.y - playerPos.y) * k, z: playerPos.z + (p.z - playerPos.z) * k }
  }
  return p
}

// The per-tick web hook, built once per mode and called each fixed step
// before the shared motor step. Takes the raw player input, the step time
// and the view, runs the mode's fixedStep with what this tick can offer, and
// returns the input the shared motor step sees (spideyInputSplit): the swing
// input stripped always, everything neutral while the web holds the root.
export function createWebHook(mode, scaffold = scaffoldWebPoint) {
  let aim = null   // where the view points at the ask: the web goes there
  let chord = null // the tether plane's forward, set at the attach
  return function webTick(input, dt, time, camera, playerPos) {
    let stepped = false
    if (!mode.attached) {
      if (input.grip) {
        // The ask: aim once per hold, offer the point; the mode's cooldown
        // says not yet by returning 'idle', and the aim stands for the next
        // tick so a held swing chains through the cooldown.
        aim ??= viewForward(camera)
        const point = scaffold(playerPos, aim)
        mode.fixedStep(dt, { time, webPoint: point, groundHeight: 0 })
        stepped = mode.attached
        if (mode.attached) chord = chordFromAnchor(playerPos, point)
      } else {
        aim = null
        mode.fixedStep(dt, { time }) // idle: the mode advances nothing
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
      const r = mode.fixedStep(dt, {
        time, tetherFwd: chord, inputDir: dir, inputMag: mag,
        jumpCharge: 0, roadHeight: 0, groundHeight: 0,
      })
      if (r.event === 'release') chord = null
    }
    return spideyInputSplit(input, mode.attached).input
  }
}

export default { viewForward, chordFromAnchor, scaffoldWebPoint, createWebHook }
