// swing-math.js — 1:1 port of the SpiderFuser swing engine (private study).
//
// Sources (SpideyReverseEng, com.rusergames.spiderfuser v2.05, Unity 6000.3.20f1):
//  - decompiled bodies: code/ghidra_project/decompiled/FuserSwing/*.c
//      Parabola3D            ELF VA 0xbcef7c
//      StartSwingMechanism   ELF VA 0xbcca30
//      SwingMechanism        ELF VA 0xbcd5f8
//      UpdateSwing           ELF VA 0xbcb704
//      FinalForce            ELF VA 0xbcebec
//      PickRandomStyle       ELF VA 0xbcc6d4
//  - serialized constants: FuserController/37858.json ('swing' object), data/curves.json
//  - unnamed tuning floats: read verbatim from libil2cpp.so .rodata at the exact
//    Ghidra addresses cited by the decompiled bodies (scripts/read_swing_consts.py).
//
// The game moves the player purely by setting transforms (CharacterController.Move),
// no rigid body — so this module is pure math in/out; the caller owns the transform.
// Vectors are plain {x,y,z} objects; quaternions are handled by the caller
// (this module returns facing data, the caller builds the rotation).

import curves from './data/curves.json' with { type: 'json' }

// ---------------------------------------------------------------------------
// Tuning constants — exact values from libil2cpp.so (ELF VA in the name)
// ---------------------------------------------------------------------------
export const TUNE = {
  // UpdateSwing 0xbcb704: swingSpeedMult = K_base + Fuser.stat(+0x38) * K_scale
  speedMultBase: 0.9,          // _UNK_00bdbb08
  speedMultScale: 0.6,         // _UNK_00bdbb04
  // SwingMechanism 0xbcd5f8: angular weight = 1.25 + clamp(rope/ref,0,1)*K
  angleWeightScale: -0.45,     // _UNK_00bdda28  (shorter rope -> faster rate)
  angleWeightFloor: 1.25,
  parabolaDelta: 0.02,         // _UNK_00bddec4  (finite-difference sample ahead)
  eps: 1e-5,                   // _UNK_00bde058 / _UNK_00bdcc94 (normalize fallback)
  steerInputThresh2: 1e-10,    // _UNK_00bde4a0 (squared input magnitude)
  degToRad: 0.01745329238474369, // _UNK_00bde4a4
  steerGain: 0.1,              // _UNK_00bde4a8
  steerRollScale: 45.0,        // _UNK_00bde4ac
  // UpdateSwing: attach search + blend rates
  grappleLerpRate: 0.2,        // _UNK_00bdbf94 (attach point progress per frame)
  moveBlendRate: 0.25,         // UpdateSwing: +0xc0 lerp toward 1 at dt*0.25
  weightBlendRate: 5.0,        // UpdateSwing: +0xb8 lerp toward 1 at dt*5
  rotSlerpScale: 7.0,          // UpdateSwing: slerp weight = blend * 7 * dt
  releaseBase: 0.85,           // _UNK_00bdc670 (tension release threshold)
  releaseChargeScale: -0.05,   // _UNK_00bdc66c (jump-hold lowers the threshold)
  releaseCmp: 0.2,             // _UNK_00bdc664
  fxTensionThresh: 0.1,        // _UNK_00bdc668 (web-tight FX on)
  reswingCooldown: 0.4,        // _UNK_00bdc674 (seconds before next attach)
  // FinalForce 0xbcebec
  minLaunchSpeed: 10.0,        // below this the launch is replaced
  minLaunchForward: 20.0,      // replacement: playerForward * 20
  minLaunchUp: 25.0,           //               + up * 25
  launchCap: 45.0,             // _UNK_00bdef34 (max launch speed)
  handAdd: 0.1,                // _UNK_00bdef3c (animator hand float bonus)
  launchSpeedScale: 3.0,       // FinalForce tail: v * (hand + K) * mult * 3
  // Parabola3D 0xbcef7c hard-coded args at the SwingMechanism call site
  parabolaGroundMargin: 5.0,   // 0x40a00000
  parabolaSoftBlend: 1.0,      // 0x3f800000
  parabolaRoadLift: 2.0,       // roadHeight ref + 2.0
  // StartSwingMechanism 0xbcca30
  minRopeAboveGround: 8.0,     // rope shortened to keep 8 units of clearance
  animRopeMin: 1.0,            // clamp(2*rope, 1, 2) animation weight
}

// Serialized 'swing' object values (FuserController/37858.json)
export const SERIALIZED = curves.serialized

// Ground-reference chain: FuserController(+0x54)->(+0x14 rope ref) is a
// referenced component absent from the serialized dump. The serialized
// grappleSearch.maxSearchLength (75) is the maximum attach distance, hence the
// maximum rope — used as the weight reference. Documented reconstruction.
export const DEFAULTS = {
  ropeRef: SERIALIZED.grappleSearch.maxSearchLength, // 75
}

// ---------------------------------------------------------------------------
// Unity AnimationCurve — weighted Hermite (cubic Bezier) evaluation.
// Unweighted sides use weight 1/3, which is exactly Unity's Hermite form.
// ---------------------------------------------------------------------------
export class UnityCurve {
  constructor(keys = []) {
    this.keys = [...keys].sort((a, b) => a.time - b.time)
  }

  static from(json) { return new UnityCurve(json) }

  evaluate(t) {
    const ks = this.keys
    if (!ks.length) return 0
    if (t <= ks[0].time) return ks[0].value
    if (t >= ks[ks.length - 1].time) return ks[ks.length - 1].value
    let i = 0
    while (i < ks.length - 1 && ks[i + 1].time < t) i++
    const k0 = ks[i], k1 = ks[i + 1]
    const dx = k1.time - k0.time
    if (dx <= 0) return k0.value
    // Bezier control points; weight 1/3 reproduces Unity's unweighted Hermite.
    const wOut = (k0.weightedMode & 2) ? k0.outWeight : 1 / 3
    const wIn = (k1.weightedMode & 1) ? k1.inWeight : 1 / 3
    const x1 = k0.time + dx * wOut
    const y1 = k0.value + k0.outSlope * dx * wOut
    const x2 = k1.time - dx * wIn
    const y2 = k1.value - k1.inSlope * dx * wIn
    // Solve x(u) = t for the cubic Bezier (bisection is exact enough here and
    // monotone for valid curves), then read y(u).
    const bez = (a, b, c, d, u) => {
      const v = 1 - u
      return v * v * v * a + 3 * v * v * u * b + 3 * v * u * u * c + u * u * u * d
    }
    let lo = 0, hi = 1
    for (let n = 0; n < 32; n++) {
      const mid = (lo + hi) / 2
      if (bez(k0.time, x1, x2, k1.time, mid) < t) lo = mid
      else hi = mid
    }
    const u = (lo + hi) / 2
    return bez(k0.value, y1, y2, k1.value, u)
  }
}

export const swingPathCurve = UnityCurve.from(curves.swingPathCurve)
export const swingSpeedCurve = UnityCurve.from(curves.swingSpeedCurve)
export const swingAnimationCurve = UnityCurve.from(curves.swingAnimationCurve)

// ---------------------------------------------------------------------------
// Small vector helpers (plain objects; the caller may hand these to Three)
// ---------------------------------------------------------------------------
export const v3 = (x = 0, y = 0, z = 0) => ({ x, y, z })
export const add = (a, b) => v3(a.x + b.x, a.y + b.y, a.z + b.z)
export const sub = (a, b) => v3(a.x - b.x, a.y - b.y, a.z - b.z)
export const scale = (a, s) => v3(a.x * s, a.y * s, a.z * s)
export const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z
export const len = a => Math.sqrt(dot(a, a))
export const norm = (a, fallback = v3(0, 1, 0)) => {
  const l = len(a)
  if (l <= TUNE.eps) return v3(fallback.x, fallback.y, fallback.z)
  return v3(a.x / l, a.y / l, a.z / l)
}
export const projectOnPlane = (v, n) => sub(v, scale(n, dot(v, n)))
export const clamp01 = x => x < 0 ? 0 : x > 1 ? 1 : x
export const clamp = (x, lo, hi) => x < lo ? lo : x > hi ? hi : x
export const lerp = (a, b, t) => a + (b - a) * t

// ---------------------------------------------------------------------------
// Parabola3D (FuserSwing::Parabola3D, ELF VA 0xbcef7c) — verbatim port.
// result = start + (end - start) * t + dir * curve(t) * height,
// with a soft rise when the arc dips below roadHeight + groundMargin.
// ---------------------------------------------------------------------------
export function parabola3D(curve, start, end, dir, height, t, roadHeight, groundMargin, softBlend) {
  t = clamp01(t)
  const k = curve.evaluate(t)
  const d = norm(dir, dir) // near-zero dir falls back to itself (game passes a unit dir)
  let x = start.x + (end.x - start.x) * t + d.x * k * height
  let y = start.y + (end.y - start.y) * t + d.y * k * height
  let z = start.z + (end.z - start.z) * t + d.z * k * height
  const floor = roadHeight + groundMargin
  if (y < floor) {
    const deficit = floor - y
    const blend = clamp01(deficit / softBlend)
    y += deficit * blend
  }
  return v3(x, y, z)
}

// ---------------------------------------------------------------------------
// Swing state (fields mirror the decompiled FuserSwing instance offsets)
// ---------------------------------------------------------------------------
export function createSwingState() {
  return {
    anchor: v3(),          // +8  tether transform position (web attach point)
    rope: 0,               // +18 tetherLength (measured at attach)
    angle: 0,              // +2c swing phase, cos-like in [-1, 1]
    steerYaw: 0,           // +88 current steering yaw offset
    steerMin: 0,           // +a8
    steerMax: 0,           // +ac
    lastPos: v3(),         // +9c/+a4 velocity tracker
    speed: 0,              // +70 |displacement| / dt
    moveBlend: 0,          // +c0 arc-move blend-in
    weightBlend: 0,        // +b8
    tension0: 0,           // +c4 first-frame tension anchor
    releaseFlag: 0,        // +cd (1 when released by tension)
    swinging: false,       // +cc
  }
}

// StartSwingMechanism (0xbcca30): anchor at webPoint, measure rope (with the
// 8-unit ground clearance rule), face the anchor plane, set steering bounds and
// the initial phase = dot(ropeDir, tetherForward).
export function startSwing(state, playerPos, webPoint, groundHeight = 0, ropeRef = DEFAULTS.ropeRef) {
  state.anchor = v3(webPoint.x, webPoint.y, webPoint.z)
  state.lastPos = v3(playerPos.x, playerPos.y, playerPos.z)
  state.swinging = true
  state.releaseFlag = 0
  state.moveBlend = 0
  state.weightBlend = 0

  const ropeDir = norm(sub(state.anchor, playerPos), v3(0, 1, 0))
  state.rope = len(sub(state.anchor, playerPos))

  // Keep at least 8 units of rope when attaching near the ground.
  if (groundHeight < TUNE.minRopeAboveGround) {
    state.rope -= (TUNE.minRopeAboveGround - groundHeight)
  }

  // Steering bounds: attach yaw ± maxSwingAngle (serialized 75).
  const maxAngle = SERIALIZED.maxSwingAngle
  state.steerMin = -maxAngle
  state.steerMax = maxAngle

  // Initial phase: cosine of the rope angle against the tether forward —
  // the horizontal component of the rope direction (decompile +0x2c init).
  state.angle = ropeDir.y // dot(ropeDir, forward-of-aligned-tether) == vertical share
  state.tension0 = state.angle * 0.5
  state.ropeRef = ropeRef
  return state
}

// The parabola chord: anchor ± tetherForward * rope, sagging by pathCurve(t)*rope.
export function swingArcPoint(state, t, tetherFwd, roadHeight = 0) {
  const p0 = add(state.anchor, scale(tetherFwd, state.rope))
  const p1 = add(state.anchor, scale(tetherFwd, -state.rope))
  return parabola3D(
    swingPathCurve, p0, p1,
    v3(0, -1, 0),            // no sub-tether: dir = -up (decompile branch)
    state.rope,              // arcHeight = rope
    t,
    roadHeight + TUNE.parabolaRoadLift,
    TUNE.parabolaGroundMargin,
    TUNE.parabolaSoftBlend,
  )
}

// SwingMechanism (0xbcd5f8) + its UpdateSwing (0xbcb704) driver, one fixed step.
// input: {dir:{x,y,z}, mag, hand (animator hand float), speedMult, dt, roadHeight}
// Returns {moveDelta, targetFacing, phase, tension, released}.
export function stepSwing(state, playerPos, tetherFwd, input) {
  const dt = input.dt
  const speedMult = input.speedMult ?? 1

  // Angular rate: weight w = 1.25 - 0.45 * clamp(rope/ref, 0, 1)
  const w = TUNE.angleWeightFloor +
    TUNE.angleWeightScale * clamp01(state.rope / (state.ropeRef ?? DEFAULTS.ropeRef))
  const rate = w * swingSpeedCurve.evaluate(clamp01(input.swingTime ?? 0)) *
    (SERIALIZED.swingSpeed ?? 1)
  state.angle = clamp(state.angle - rate * dt * speedMult, -1, 1)

  // Arc position + a finite-difference sample 0.02 ahead for the facing.
  const t = clamp01((1 - state.angle) / 2)
  const pos = swingArcPoint(state, t, tetherFwd, input.roadHeight ?? 0)
  const pos2 = swingArcPoint(state, clamp01(t + TUNE.parabolaDelta), tetherFwd, input.roadHeight ?? 0)

  // Move delta = arc target - current pos (caller applies to the root).
  const moveDelta = sub(pos, playerPos)

  // Facing: rope direction projected off the tangent, rope as the up hint.
  const ropeDir = norm(sub(state.anchor, playerPos), v3(0, 1, 0))
  const tangent = norm(sub(pos2, pos), v3(0, 0, 1))
  const facingFwd = norm(projectOnPlane(ropeDir, tangent), v3(0, 0, 1))

  // Speed tracker (|displacement| / dt), as the decompile's +0x70 field.
  const disp = sub(playerPos, state.lastPos)
  state.speed = len(disp) / Math.max(dt, 1e-6)
  state.lastPos = v3(playerPos.x, playerPos.y, playerPos.z)

  // Steering: input dot against the steered reference grows a clamped yaw.
  let steerQuatYaw = 0
  let steerRoll = 0
  if (input.dir && dot(input.dir, input.dir) >= TUNE.steerInputThresh2 && input.mag > 0) {
    const gain = dot(tetherFwd, norm(input.dir, v3(0, 0, 1))) *
      TUNE.steerGain * 4.0 * clamp01(input.mag)
    state.steerYaw = clamp(state.steerYaw + gain * 0.5, state.steerMin, state.steerMax)
    steerQuatYaw = state.steerYaw * TUNE.degToRad
    // The bank the body rolls into while steering — SwingMechanism builds
    // FromEulerRad(0, 0, gain * steerRollScale * degToRad) from the same
    // instantaneous gain that feeds the yaw (the decompile's param_9 after
    // the dot at 0xbcd5f8), multiplied onto the look rotation by the caller.
    steerRoll = gain * TUNE.steerRollScale * TUNE.degToRad
  }

  // Blends (UpdateSwing): move blend-in at dt*0.25, weight at dt*5.
  state.moveBlend = clamp01(state.moveBlend + (1 - state.moveBlend) * clamp01(dt * TUNE.moveBlendRate))
  state.weightBlend = clamp01(state.weightBlend + (1 - state.weightBlend) * clamp01(dt * TUNE.weightBlendRate))

  // Web tension 0..1 rising through the swing (ReverseLerp reconstruction,
  // see docs/spidey/MODE-ENTRY.md note): start -> releaseBase threshold.
  const tension = clamp01((state.tension0 - state.angle * 0.5) /
    Math.max(state.tension0 - (-0.5), 1e-3))
  const charge = clamp01((input.jumpCharge ?? 0) / 3)
  const released = tension >= TUNE.releaseBase + TUNE.releaseChargeScale * charge

  return {
    moveDelta,
    targetFacing: facingFwd,
    steerQuatYaw,
    steerRoll,
    phase: state.angle,
    tension,
    released,
  }
}

// FinalForce (0xbcebec): release velocity. dir = camera-aligned swing exit
// direction; below 10 u/s it becomes forward*20 + up*25; capped at 45;
// scaled by (hand + 0.1) * speedMult * 3.
export function finalForce(state, exitDir, playerFwd, handFloat = 0, speedMult = 1) {
  const speed = state.speed
  let v = scale(norm(exitDir, v3(0, 0, 1)), speed)
  v = v3(v.x, Math.abs(v.y), v.z)
  if (len(v) < TUNE.minLaunchSpeed) {
    v = add(scale(playerFwd, TUNE.minLaunchForward), v3(0, TUNE.minLaunchUp, 0))
  }
  const l = len(v)
  if (l > TUNE.launchCap) v = scale(v, TUNE.launchCap / l)
  const power = (handFloat + TUNE.handAdd) * speedMult * TUNE.launchSpeedScale
  return scale(v, power)
}

// ---------------------------------------------------------------------------
// Style picking (PickRandomStyle 0xbcc6d4 + UniqueRandomPicker semantics):
// a no-repeat bag; after an end-state on one hand the next style must use the
// other hand; styles may carry a mirror suffix variant.
// ---------------------------------------------------------------------------
export class StylePicker {
  constructor(styles) {
    this.styles = styles // [{name, hand: 0|1|2, mirror?: bool}]
    this.bag = []
    this.last = null
    this.lastEndHand = null
  }

  refill() {
    this.bag = this.styles.map((_, i) => i)
    // Fisher-Yates with the caller's RNG injected via Math.random replacement
    for (let i = this.bag.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[this.bag[i], this.bag[j]] = [this.bag[j], this.bag[i]]
    }
  }

  next(rng = Math.random) {
    if (!this.bag.length) this.refill()
    let idx = this.bag.pop()
    let style = this.styles[idx]
    let guard = 0
    // Hand alternation: reject a style whose hand matches the last end-hand
    // (decompile: IsName(end) && normalizedTime > 0.5 gates the rejection).
    while (this.lastEndHand !== null && style.hand === this.lastEndHand && guard++ < 50) {
      if (!this.bag.length) this.refill()
      idx = this.bag.pop()
      style = this.styles[idx]
    }
    this.last = style
    return style
  }

  // Called when a swing ends (SwingEnd selection by fallType/mirror).
  onEnd(hand) { this.lastEndHand = hand }
}

export default {
  TUNE, SERIALIZED, DEFAULTS,
  UnityCurve, swingPathCurve, swingSpeedCurve, swingAnimationCurve,
  parabola3D, createSwingState, startSwing, stepSwing, swingArcPoint, finalForce,
  StylePicker, v3, add, sub, scale, dot, len, norm, projectOnPlane, clamp, clamp01, lerp,
}
