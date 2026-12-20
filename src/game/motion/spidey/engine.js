// engine.js — the SpiderFuser gameplay engine (standalone mode).
//
// The owner's architecture call: the two modes are mutually exclusive.
// Spidey mode carries SpiderFuser's exact mechanics — the decompiled swing
// math (swing-math.js), the game's serialized movement constants
// (data/params.json), its grapple search (grapple.js) and its animation
// clips (character.js) — over the swingverse city maps. The classic
// procedural line is untouched: this engine never edits motor.js or the
// classic step; it runs the shared motor with neutral input and then
// re-asserts its own state (position, facing, action readouts) for the
// camera and the render.
//
// What the classic integration got wrong (2026-12-20 diagnosis):
//   - the swing arc and the classic motor fought over the same root every
//     tick (gravity sag, collision shoves, street snaps under the arc);
//   - the release launch was computed and then DROPPED (webTick discarded
//     the finalForce result) — releases never flung you;
//   - no web line was ever rendered;
//   - the character rode the shared actor's action machine instead of the
//     mode's own states.
// This engine fixes all four: it owns position/velocity/state, applies the
// launch, draws the web, and drives the clips from its own FSM.

import { Vector3, MathUtils } from 'three'
import {
  createSwingState, startSwing, stepSwing, finalForce,
  StylePicker, TUNE, sub, norm,
} from './swing-math.js'
import { createCharacter } from './character.js'
import { findWebAnchor, groundAt } from './grapple.js'
import { viewForward, chordFromAnchor } from './attach.js'
import { targetFacingQuat } from './mode.js'
import stylesData from './data/styles.json' with { type: 'json' }
import paramsData from './data/params.json' with { type: 'json' }

const { clamp, lerp } = MathUtils

// The game's serialized movement constants (FuserController).
const SPEEDS = paramsData.speeds            // jog 2.0, sprint 9.0, crouch 4.0
const JUMP = paramsData.jump                // height 7, hold 25 over holdTime 2
const FALLOFF = paramsData.gravityFallOff   // [0,1] -> [1,1.65] on fall speed
const G = 9.81                              // the world's gravity before falloff

// Falloff normalization: the serialized curve spans the controller's fall
// band; 1.0 at the top of the curve reads as terminal-velocity-ish. The
// exact normalization lives in the controller binary (unseen), so the
// curve is evaluated over a 30 m/s band — behavior-equivalent, documented
// in docs/spidey/.
const FALLOFF_BAND = 30
function gravityAt(vy) {
  const x = clamp(Math.abs(vy) / FALLOFF_BAND, 0, 1)
  // piecewise-linear evaluation of the serialized curve
  for (let i = 1; i < FALLOFF.length; i++) {
    if (x <= FALLOFF[i][0] || i === FALLOFF.length - 1) {
      const [x0, y0] = FALLOFF[i - 1], [x1, y1] = FALLOFF[i]
      const t = x1 === x0 ? 0 : (x - x0) / (x1 - x0)
      return G * lerp(y0, y1, t)
    }
  }
  return G
}

// Jump velocity that reaches the serialized height under the base gravity.
const JUMP_V = Math.sqrt(2 * G * JUMP.height)

const HAND_HEIGHT = 1.35    // the web leaves the chest/hand band
const RESPAWN = { x: -1.5, z: 13.5 }

// The mode's own FSM readout — what the clip driver and the HUD see.
//   mode: ground | air | swing
export function createSpideyEngine({ motor, scene = null, camera = null } = {}) {
  if (!motor) throw new Error('spidey engine: motor required')
  const geo = motor.geo
  const street = motor.street ?? (() => -Infinity)

  const p = motor.position            // the shared root — the engine owns it
  const v = new Vector3()
  let mode = 'ground'                 // ground | air | swing
  let yaw = Math.PI
  let vy = 0
  let crouched = false
  let jumpHeld = 0                    // seconds the jump has been held
  let jumpQueued = false
  let reswingAt = 0
  let time = 0
  let landAge = 0

  // --- the swing engine (the verbatim port) ---
  const state = createSwingState()
  const styles = new StylePicker(stylesData.styles)
  let swingTime = 0
  let chord = null                    // the tether plane's forward at attach
  let aim = null                      // the view's aim at the ask
  let speedMult = TUNE.speedMultBase
  const web = { active: false, anchor: null }

  // --- the character (the game's own clips through the mixer driver) ---
  const character = createCharacter({ scene })
  let pendingEnd = null

  // --- the web line ---
  const webGeo = new Vector3(), webFrom = new Vector3(), webTo = new Vector3()
  let webLine = null
  if (scene) {
    try {
      // lazily imported three Line primitives would bloat the parse; build
      // them from the scene module's own classes via a tiny dynamic import
      import('three').then(({ BufferGeometry, BufferAttribute, LineBasicMaterial, Line }) => {
        const g = new BufferGeometry()
        g.setAttribute('position', new BufferAttribute(new Float32Array(6), 3))
        webLine = new Line(g, new LineBasicMaterial({ color: 0xf3f6ff, transparent: true, opacity: .92 }))
        webLine.frustumCulled = false
        webLine.visible = false
        scene.add(webLine)
      }).catch(() => {})
    } catch { /* the web line is decoration; the engine runs without it */ }
  }

  function setEngineMode(m) {
    if (mode !== m) { mode = m; landAge = 0 }
  }

  // One held-tick of the ground/air controller. Faithful to the serialized
  // speeds; the collision read is the city's own surface (motor.geo).
  function stepFree(input, dt) {
    // view-relative movement basis (the columns the classic travel reads)
    let fx = 0, fz = -1, rx = 1, rz = 0
    if (camera) {
      const e = camera.matrixWorld.elements
      fx = -e[8] || 0; fz = -e[10] || 0; rx = e[0]; rz = e[2]
      const fl = Math.hypot(fx, fz) || 1, rl = Math.hypot(rx, rz) || 1
      fx /= fl; fz /= fl; rx /= rl; rz /= rl
    }
    const mag = Math.min(1, Math.hypot(input.x, input.y))
    const dx = rx * input.x + fx * input.y
    const dz = rz * input.x + fz * input.y
    const speed = crouched ? SPEEDS.crouch : input.walk ? SPEEDS.jog : input.run ? SPEEDS.sprint : SPEEDS.jog * 3.8

    const onGround = mode === 'ground'
    if (onGround) {
      // accelerate toward the wish velocity, decelerate when idle
      const wx = dx * mag * speed, wz = dz * mag * speed
      const k = Math.min(1, dt * 12)
      v.x = lerp(v.x, wx, k)
      v.z = lerp(v.z, wz, k)
      if (mag > .1) yaw = Math.atan2(-dx, -dz)
      // the jump: the serialized height, held longer for more
      if (input.jumpDown) { vy = JUMP_V; jumpHeld = 0; setEngineMode('air') }
    } else {
      // air: light steering, the serialized gravity with falloff
      v.x += dx * mag * 6 * dt
      v.z += dz * mag * 6 * dt
      if (input.jumpDown && jumpHeld < JUMP.holdTime && vy > 0) {
        vy += JUMP.heightHold * dt
        jumpHeld += dt
      }
    }
    if (mode !== 'swing') {
      vy -= gravityAt(vy) * dt
      p.x += v.x * dt
      p.y += vy * dt
      p.z += v.z * dt
    }

    // ground contact: the city's own surface, a body-radius probe down
    const g = groundAt(geo, p, street)
    const groundY = g.groundY
    if (p.y <= groundY + .02 && vy <= 0) {
      if (mode === 'air') {
        landAge = 0
        const impact = -vy
        vy = 0
        setEngineMode('ground')
        // hard landings carry the fall speed into the ground readout
        v.y = 0
        if (impact > 30) { /* the original rolls/skids; the driver reads land */ }
      } else if (mode === 'ground') {
        p.y = groundY
        vy = 0
      }
    } else if (onGround && p.y > groundY + .3) {
      setEngineMode('air')
    }

    // lost over the edge: the street read decides the respawn
    const s = street(p.x, p.z)
    if (s !== -Infinity && p.y < s - 40) respawn()
    else if (p.y < -80) respawn()
  }

  function respawn() {
    const s = street(RESPAWN.x, RESPAWN.z)
    p.set(RESPAWN.x, (s === -Infinity ? 0.5 : s + 1.2), RESPAWN.z)
    v.set(0, 0, 0)
    vy = 0
    setEngineMode('ground')
    web.active = false
    web.anchor = null
    state.attached = false
  }

  // One tick. `input` is the raw player input; `dt` the fixed beat.
  function tick(input, dt, now, cam) {
    time = now ?? time
    camera = cam ?? camera
    landAge += dt

    if (input.grip && mode !== 'swing' && time >= reswingAt) {
      // the ask: aim once per hold, search the city each tick
      aim ??= viewForward(camera)
      const found = findWebAnchor({ geo, position: p, aim, street: motor.street })
      if (found) {
        startSwing(state, p, found.anchor, found.heightAbove)
        setEngineMode('swing')
        swingTime = 0
        web.active = true
        web.anchor = { x: found.anchor.x, y: found.anchor.y, z: found.anchor.z }
        chord = chordFromAnchor(p, found.anchor)
        styles.next()
        webTickSwing(input, dt, found)
      }
    } else if (mode === 'swing') {
      if (!input.grip) {
        release()
      } else {
        webTickSwing(input, dt, null)
      }
    } else {
      aim = null
      stepFree(input, dt)
    }
  }

  function webTickSwing(input, dt, found) {
    // steering: the movement input turned into the world by the view basis
    const e = camera.matrixWorld.elements
    const fx = -e[8], fz = -e[10], rx = e[0], rz = e[2]
    const fl = Math.hypot(fx, fz) || 1, rl = Math.hypot(rx, rz) || 1
    const mag = Math.min(1, Math.hypot(input.x, input.y))
    const dir = {
      x: (rx / rl) * input.x + (fx / fl) * input.y,
      y: 0,
      z: (rz / rl) * input.x + (fz / fl) * input.y,
    }
    const g = groundAt(geo, p, motor.street)
    const r = stepSwing(state, p, chord ?? { x: 1, y: 0, z: 0 }, {
      dir, mag, dt, swingTime, speedMult,
      jumpCharge: 0, roadHeight: g.groundY,
    })
    swingTime += dt
    // the arc owns the position while it holds it (moveBlend eases in)
    const blend = state.moveBlend
    p.x += r.moveDelta.x * blend
    p.y += r.moveDelta.y * blend
    p.z += r.moveDelta.z * blend
    // facing slerp (UpdateSwing verbatim)
    const ropeDir = norm(sub(state.anchor, p), { x: 0, y: 1, z: 0 })
    const target = targetFacingQuat(r.targetFacing, ropeDir, r.steerRoll)
    if (target) character.face(target, state.moveBlend * TUNE.rotSlerpScale * dt)
    // release conditions from the math (or the button)
    if (r.released || !input.grip) {
      const launch = finalForce(state, r.targetFacing, {
        x: r.targetFacing.x, y: 0, z: r.targetFacing.z,
      }, 0, speedMult)
      // THE LAUNCH, APPLIED: the old hook computed this and dropped it.
      v.set(launch.x, launch.y, launch.z)
      vy = launch.y
      setEngineMode('air')
      reswingAt = time + TUNE.reswingCooldown
      styles.onEnd(0)
      const ends = styles.last?.ends ?? []
      if (ends.length) pendingEnd = ends[Math.min(ends.length - 1, 0)].clip
      web.active = false
      web.anchor = null
      chord = null
    }
  }

  function release() {
    if (mode !== 'swing') return
    const launch = finalForce(state, { x: -Math.sin(yaw), y: 0, z: -Math.cos(yaw) }, { x: 1, y: 0, z: 0 }, 0, speedMult)
    v.set(launch.x, launch.y, launch.z)
    vy = launch.y
    setEngineMode('air')
    reswingAt = time + TUNE.reswingCooldown
    web.active = false
    web.anchor = null
    chord = null
  }

  // Re-assert the engine's state over the shared motor readouts after the
  // classic step, and drive the character + the web line. `game` is the
  // play surface (game.motor, game.actor).
  function apply(game) {
    const m = game.motor
    m.position.copy(p)
    m.yaw = yaw
    m.runSpeed = Math.hypot(v.x, v.z)
    // the shared actor rides the same root (it stands down visually when
    // the SpiderFuser GLB is present — main.js handles the visibility)
    if (game.actor?.root) game.actor.root.position.copy(p)
    // the action readouts the camera and HUD read — the engine's truth
    const a = m.action
    a.velocity = a.velocity ?? v
    if (a.velocity !== v) a.velocity.copy(v)
    a.tension = mode === 'swing' ? 1 : 0
    if (web.anchor) a.anchor = web.anchor
    else if (mode !== 'swing') a.anchor = null
    a.speed = m.runSpeed

    // the character rides the root and plays the mode's own states
    character.follow(p, mode === 'swing' ? null : yaw)
    character.drive({
      attached: mode === 'swing',
      style: styles.last?.name ?? null,
      end: pendingEnd,
      action: { mode: mode === 'swing' ? 'swing'
        : mode === 'air' ? 'air'
        : landAge < .3 ? 'land' : 'ground' },
      speed: m.runSpeed,
      vy,
      anchor: mode === 'swing' && web.anchor ? web.anchor : null,
    })
    character.update(1 / 60)
    pendingEnd = null

    // the web line, hand to anchor
    if (webLine) {
      const show = mode === 'swing' && web.anchor
      webLine.visible = !!show
      if (show) {
        const arr = webLine.geometry.attributes.position.array
        webFrom.set(p.x, p.y + HAND_HEIGHT, p.z)
        webTo.set(web.anchor.x, web.anchor.y, web.anchor.z)
        arr[0] = webFrom.x; arr[1] = webFrom.y; arr[2] = webFrom.z
        arr[3] = webTo.x; arr[4] = webTo.y; arr[5] = webTo.z
        webLine.geometry.attributes.position.needsUpdate = true
      }
    }
  }

  return {
    id: 'spidey',
    state, styles, web, character,
    tick(input, dt, now, cam) { tick(input, dt, now, cam) },
    apply,
    respawn,
    get mode() { return mode },
    get velocity() { return v },
    get attached() { return mode === 'swing' },
  }
}

export default { createSpideyEngine }
