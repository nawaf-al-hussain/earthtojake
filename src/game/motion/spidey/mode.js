// mode.js — SpiderFuser mode skeleton (task/spidey-mode).
//
// The mode is a separate game mode selected by `?mode=spidey` in the URL.
// Everything lives in this directory; the shared start surface gets a
// documented, owner-reviewed hook (see docs/spidey/MODE-ENTRY.md) — this
// module never mutates shared state on its own.
//
// Status (Phase 2 skeleton): the mode parses, builds, and drives the ported
// swing math against a target Object3D. The skinned character GLB is the
// owner's local asset (gitignored, IP posture in PLAN.md); without it the
// mode still runs on a proxy capsule.

import {
  createSwingState, startSwing, stepSwing, finalForce,
  StylePicker, swingPathCurve, TUNE,
} from './swing-math.js'

// True when the page URL asks for the SpiderFuser mode. Pure so the test
// suite can pin the accepted spellings.
export function spideyRequested(search = '', hasLocation = typeof location !== 'undefined') {
  try {
    const q = new URLSearchParams(search || (hasLocation ? location.search : ''))
    return (q.get('mode') || '').toLowerCase() === 'spidey'
  } catch {
    return false
  }
}

// The 13 serialized swing styles (styles.json carries the full IK tables).
// hand: which hand leads; 2 marks the mirror-suffix variants the decompile
// concatenates at PickRandomStyle (style name + ' Mirror').
const STYLE_NAMES = [
  'Swing1', 'Swing2', 'Swing3', 'Swing4', 'Swing5', 'Swing6', 'Swing7',
  'Swing8', 'Swing9', 'Swing10', 'Swing11', 'Swing12', 'Swing13',
]

// Where the owner drops the locally exported character (never committed).
export const CHARACTER_PATHS = [
  'out/spidey/spider-fuser.glb',
  'out/spidey/spider-fuser-anim.glb',
]

// Build the mode. `player` is the game's own root Object3D (moved by this
// controller, exactly as FuserSwing moved the CharacterController transform).
// Nothing outside src/game/motion/spidey/ is touched.
export function createSpideyMode({ player, input, world, fetchImpl = null } = {}) {
  if (!player) throw new Error('spidey: player root required')

  const state = createSwingState()
  const styles = new StylePicker(STYLE_NAMES.map(name => ({ name, hand: 0 })))
  let attached = false
  let swingTime = 0
  let reswingAt = 0
  let speedMult = TUNE.speedMultBase
  const web = { active: false, anchor: null } // web-line render hook (Phase 3)

  // Character load: owner-local GLB when present, proxy otherwise. The promise
  // resolves with a description either way so the mode can report honestly.
  const character = { source: 'proxy', object: player, ready: Promise.resolve('proxy') }

  // One fixed step of the swing engine. Mirrors UpdateSwing's swinging branch:
  // step the math, move the root by the arc delta, slerp toward the target
  // facing, and watch the release conditions.
  function fixedStep(dt, ctx = {}) {
    if (!attached) {
      // Attach search: when the player holds swing input, find a web point
      // (Phase 3 raycasts the city; the skeleton accepts a supplied point).
      const point = ctx.webPoint
      const now = ctx.time ?? 0
      if (point && now >= reswingAt) {
        startSwing(state, player.position, point, ctx.groundHeight ?? 0)
        attached = true
        swingTime = 0
        web.active = true
        web.anchor = { x: point.x, y: point.y, z: point.z }
        styles.next()
        return { event: 'attach' }
      }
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
    // CharacterController.Move pattern).
    player.position.x += r.moveDelta.x
    player.position.y += r.moveDelta.y
    player.position.z += r.moveDelta.z
    if (ctx.lookAt) ctx.lookAt(r.targetFacing)

    if (r.released || ctx.forceRelease) {
      const launch = finalForce(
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
      return { event: 'release', launch }
    }
    return { event: 'swing', tension: r.tension, phase: r.phase }
  }

  return {
    id: 'spidey',
    state,
    styles,
    web,
    character,
    fixedStep,
    setSpeedStat(stat) { speedMult = TUNE.speedMultBase + TUNE.speedMultScale * stat },
    get attached() { return attached },
  }
}

export default { spideyRequested, createSpideyMode, CHARACTER_PATHS }
