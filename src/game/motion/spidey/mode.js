// mode.js — SpiderFuser mode (task/spidey-mode).
//
// The mode is the game's front door: every address opens as the SpiderFuser
// engine on the swingverse maps, and `?mode=classic` (or the pause menu's
// switch, which rewrites the address and reloads — a boot-time choice, as a
// city is) lands the shared actor instead. Everything lives in this
// directory; the hook into the shared start surface is applied in
// src/main.js and documented in docs/spidey/MODE-ENTRY.md per the scope
// contract, whose owner approved the mode-selection surface
// (docs/spidey/SCOPE-CONTRACT.md) — inverted to default-on by the owner's
// 2026-12-20 call.
//
// Status (Phase 2 skeleton): the mode parses, builds, and drives the ported
// swing math against a target Object3D. The skinned character GLB is the
// owner's local asset (gitignored, IP posture in PLAN.md); without it the
// mode still runs on a proxy capsule.

import {
  createSwingState, startSwing, stepSwing, finalForce,
  StylePicker, swingPathCurve, TUNE, sub, norm,
} from './swing-math.js'
import { createCharacter, CHARACTER_PATHS } from './character.js'
import stylesData from './data/styles.json' with { type: 'json' }
import { Quaternion, Matrix4, Vector3 } from 'three'

// Where the owner drops the locally exported character — re-exported from
// character.js, which owns the paths and the loader.
export { CHARACTER_PATHS }

// True when the page runs the SpiderFuser mode. The SpiderFuser engine on
// the swingverse maps IS the game's front door now: every address opens as
// SpiderFuser, and `?mode=classic` (case-insensitive) lands the shared
// actor instead — the mode-selection surface the scope contract approved,
// inverted by the owner's call ("all I wanted was the spider fuser gameplay
// engine with the swingverse maps"). Pure so the test suite can pin the
// accepted spellings.
export function spideyRequested(search = '', hasLocation = typeof location !== 'undefined') {
  try {
    const q = new URLSearchParams(search || (hasLocation ? location.search : ''))
    return ((q.get('mode') || '').toLowerCase()) !== 'classic'
  } catch {
    return false
  }
}

// The menu switch flips between the SpiderFuser front door (the default:
// no mode parameter at all) and the classic actor (`?mode=classic`); every
// other parameter is preserved. Pure for the tests.
export function spideyToggleSearch(search = '') {
  const q = new URLSearchParams(search)
  if (((q.get('mode') || '').toLowerCase()) === 'classic') q.delete('mode')
  else q.set('mode', 'classic')
  const s = q.toString()
  return s ? '?' + s : ''
}

// Who drives this tick. In spidey mode the shared swing input belongs to the
// web, so the motor's copy of it is stripped every tick (grip and its edges,
// the rope's whip and aim); while the web holds the root the motor is held
// neutral as well — the arc owns the position, and stepSwing's moveDelta is
// measured against the arc's own target, so whatever drift the neutral motor
// adds between the steps is corrected by the next one. A fresh object each
// call: play.js stamps fields onto the input it is given.
export function spideyInputSplit(input, attached) {
  const stripped = { ...input, grip: false, gripDown: false, gripUp: false, whip: 0, aim: false }
  if (!attached) return { input: stripped }
  return { input: { ...stripped, x: 0, y: 0, walk: false, run: false, jump: false, jumpDown: false, dive: false } }
}

// The 13 serialized swing styles (styles.json carries the full IK tables
// and the SwingEnd tables the release plays from — GetSwingEnd's data).
const STYLE_ENTRIES = stylesData.styles

// ---------------------------------------------------------------------------
// The swing facing (UpdateSwing 0xbcb704 + SwingMechanism 0xbcd5f8).
// The decompile slerps the transform's rotation toward SwingMechanism's
// target quaternion at moveBlend * 7 * dt; SwingMechanism builds that target
// as Unity's LookRotation(ropeDir projected off the tangent, ropeDir), and
// while the player steers, multiplies a roll onto it:
// FromEulerRad(0, 0, gain * 45 * degToRad) — the bank the body rolls into.
// The multiply order is LookRotation * roll (the decompile's Hamilton
// product matches it on x and w; semantically it banks the up vector about
// the final forward axis, the swing's lean-into-the-turn).
// ---------------------------------------------------------------------------
const _m = new Matrix4(), _xAxis = new Vector3(), _yAxis = new Vector3(),
  _zAxis = new Vector3(), _roll = new Quaternion(), _Z = new Vector3(0, 0, 1)

// Unity's Quaternion.LookRotation(forward, up): +Z along forward, +Y toward
// up (orthogonalized). A degenerate forward (parallel to the rope up) returns
// null — the caller keeps the current facing for the tick, as Unity's warning
// path effectively does.
export function targetFacingQuat(forward, up, roll = 0) {
  _zAxis.set(forward.x, forward.y, forward.z).normalize()
  _xAxis.set(up.x, up.y, up.z).cross(_zAxis)
  if (!Number.isFinite(_xAxis.lengthSq()) || _xAxis.lengthSq() <= TUNE.eps * TUNE.eps) return null
  _xAxis.normalize()
  _yAxis.crossVectors(_zAxis, _xAxis)
  _m.makeBasis(_xAxis, _yAxis, _zAxis)
  const q = new Quaternion().setFromRotationMatrix(_m)
  if (roll) {
    _roll.setFromAxisAngle(_Z, roll)
    q.multiply(_roll) // look * roll: the bank reads about the final forward
  }
  return q
}

// Where the owner drops the locally exported character (never committed).
// (Moved to character.js; re-exported above.)

// Build the mode. `player` is the game's own root Object3D (moved by this
// controller, exactly as FuserSwing moved the CharacterController transform).
// `geo` is the city's collision query surface (motor.geo: query/top/occluded)
// — the grapple search reads it through attach.js; without it the mode has no
// web to offer (the search returns null). `scene` + `fetchImpl` +
// `makeLoader` reach the character loader: with the owner-local GLB present
// the skinned SpiderFuser rides the root; without it the mode stays on the
// shared actor (proxy) and reports it honestly. Nothing outside
// src/game/motion/spidey/ is touched.
export function createSpideyMode({ player, geo = null, scene = null,
  fetchImpl = null, makeLoader = null, shared = null, body = 'glb',
  input, world } = {}) {
  if (!player) throw new Error('spidey: player root required')

  const state = createSwingState()
  const styles = new StylePicker(STYLE_ENTRIES)
  let attached = false
  let swingTime = 0
  let reswingAt = 0
  let speedMult = TUNE.speedMultBase
  const web = { active: false, anchor: null } // web-line render hook (Phase 3)

  // Character load: owner-local GLB when present, proxy otherwise. The promise
  // resolves with a description either way so the mode can report honestly.
  const character = createCharacter({ scene, fetchImpl, makeLoader, shared,
  // An empty path list resolves 'proxy' at once: the shared actor keeps
  // the body and no GLB bytes are fetched.
  paths: body === 'glb' ? CHARACTER_PATHS : [] })
  let pendingEnd = null // the release clip's name, consumed by the next drive

  // The serialized SwingEnd tables: the release clip comes from the picked
  // style's ends, chosen by the animator hand float mapped straight across
  // the table (reconstruction: the decompile's GetSwingEnd(data, hand)
  // mapping is not visible; fallType/mirror dressing lands with locomotion).
  function pickEnd(handFloat = 0) {
    const ends = styles.last?.ends ?? []
    if (!ends.length) return null
    const i = Math.min(ends.length - 1, Math.max(0, Math.floor(handFloat * ends.length)))
    return ends[i].clip
  }

  // The character rides the root: position always; while the web does not
  // hold the root, the shared actor's own yaw convention (play.js reads
  // motor.yaw, so the mode reads the same field — reconstruction note 5's
  // convention question answered by reading what play.js reads). The mixer
  // advances on the mode's fixed step, the same clock play.js animates on.
  function syncCharacter(dt, ctx) {
    character.follow(player.position, attached ? null : ctx.yaw)
    character.drive({
      attached,
      style: styles.last?.name ?? null,
      end: pendingEnd,
      action: ctx.action?.mode ?? null,
      speed: ctx.speed ?? 0,
      vy: ctx.vy ?? 0,
      anchor: attached && web.anchor ? web.anchor : null,
    })
    pendingEnd = null
    character.update(dt)
  }

  // One fixed step of the swing engine. Mirrors UpdateSwing's swinging branch:
  // step the math, move the root by the arc delta, slerp toward the target
  // facing, and watch the release conditions.
  function fixedStep(dt, ctx = {}) {
    if (!attached) {
      // Attach search: when the player holds swing input, the hook offers
      // what the grapple search found (grapple.js).
      const point = ctx.webPoint
      const now = ctx.time ?? 0
      if (point && now >= reswingAt) {
        startSwing(state, player.position, point, ctx.groundHeight ?? 0)
        attached = true
        swingTime = 0
        web.active = true
        web.anchor = { x: point.x, y: point.y, z: point.z }
        styles.next()
        syncCharacter(dt, ctx)
        return { event: 'attach' }
      }
      syncCharacter(dt, ctx)
      return { event: 'idle' }
    }

    const r = stepSwing(state, player.position, ctx.tetherFwd ?? { x: 1, y: 0, z: 0 }, {
      dir: ctx.inputDir ?? { x: 0, y: 0, z: 0 },
      mag: ctx.inputMag ?? 0,
      dt,
      swingTime,
      speedMult,
      jumpCharge: ctx.jumpCharge ?? 0,
      roadHeight: ctx.roadHeight ?? 0,
    })
    swingTime += dt

    // Move + turn the root (transform-driven, no rigid body — the game's own
    // CharacterController.Move pattern). The arc's authority blends in through
    // the decompile's moveBlend (+0xc0): UpdateSwing applies the swing's move
    // as a lerp toward the arc target at that blend, so the attach eases the
    // player onto the arc over the first moments instead of snapping them —
    // the same gradual takeover the original shows when a web catches.
    const blend = state.moveBlend
    player.position.x += r.moveDelta.x * blend
    player.position.y += r.moveDelta.y * blend
    player.position.z += r.moveDelta.z * blend
    if (ctx.lookAt) ctx.lookAt(r.targetFacing)

    // The facing slerp, verbatim from UpdateSwing: the rotation eases toward
    // SwingMechanism's target (look along the arc + the steering bank) at
    // moveBlend * 7 * dt — the same gradual takeover the position already
    // eases in through. The character's own root turns; the shared actor's
    // yaw field is untouched (reconstruction note 5).
    const ropeDir = norm(sub(state.anchor, player.position), { x: 0, y: 1, z: 0 })
    const target = targetFacingQuat(r.targetFacing, ropeDir, r.steerRoll)
    if (target) character.face(target, state.moveBlend * TUNE.rotSlerpScale * dt)

    let launch = null
    if (r.released || ctx.forceRelease) {
      launch = finalForce(
        state,
        r.targetFacing,
        ctx.playerFwd ?? { x: 1, y: 0, z: 0 },
        ctx.handFloat ?? 0,
        speedMult,
      )
      attached = false
      web.active = false
      reswingAt = (ctx.time ?? 0) + TUNE.reswingCooldown
      styles.onEnd(ctx.endHand ?? 0)
      pendingEnd = pickEnd(ctx.handFloat ?? 0)
    }
    // One character sync per tick, release included: the end clip rides the
    // same drive call that sees attached flip back to false.
    syncCharacter(dt, ctx)
    if (launch) return { event: 'release', launch }
    // The arc's own facing rides the event: hooks (and the tests) that want
    // to read the swing's facing get the same unit the slerp chases.
    return { event: 'swing', tension: r.tension, phase: r.phase, facing: r.targetFacing }
  }

  return {
    id: 'spidey',
    state,
    styles,
    web,
    character,
    fixedStep,
    setSpeedStat(stat) { speedMult = TUNE.speedMultBase + TUNE.speedMultScale * stat },
    geo,
    get attached() { return attached },
  }
}

export default { spideyRequested, spideyToggleSearch, spideyInputSplit, createSpideyMode, CHARACTER_PATHS }
