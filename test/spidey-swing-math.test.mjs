// Unit tests for the SpiderFuser swing-math port (task/spidey-mode).
// Expected values are hand-computed from the decompiled bodies
// (Parabola3D 0xbcef7c, SwingMechanism 0xbcd5f8, FinalForce 0xbcebec)
// and the serialized constants in data/curves.json.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  TUNE, SERIALIZED,
  UnityCurve, swingPathCurve,
  parabola3D, createSwingState, startSwing, stepSwing, swingArcPoint, finalForce,
  StylePicker,
} from '../src/game/motion/spidey/swing-math.js'

test('swingPathCurve matches its serialized key values', () => {
  const c = swingPathCurve
  assert.ok(Math.abs(c.evaluate(0) - 0) < 1e-3)
  // last key lives at t=1.00145, not 1
  assert.ok(Math.abs(c.evaluate(1.0014541149139404) - (-0.016508210450410843)) < 1e-6)
  // peak key: time 0.50079, value 1.00328
  assert.ok(Math.abs(c.evaluate(0.50079) - 1.0032827854) < 1e-6)
  // just past the peak the curve starts falling (slope 0.0337 at the key)
  assert.ok(c.evaluate(0.6) < c.evaluate(0.50079))
})

test('UnityCurve unweighted Hermite equals the analytic Hermite sample', () => {
  // two keys, linear-ish: (0,0) slope 2 out, (1,1) slope 2 in, no weights.
  const c = UnityCurve.from([
    { time: 0, value: 0, inSlope: 2, outSlope: 2, weightedMode: 0, inWeight: 0, outWeight: 0 },
    { time: 1, value: 1, inSlope: 2, outSlope: 2, weightedMode: 0, inWeight: 0, outWeight: 0 },
  ])
  // cubic Hermite p(t) = (t^3-2t^2+t)*2 + (-2t^3+3t^2)*1 + (t^3-t^2)*2
  // p(0.5) = 0.5, p(0.25) = 0.34375
  assert.ok(Math.abs(c.evaluate(0.5) - 0.5) < 1e-6)
  assert.ok(Math.abs(c.evaluate(0.25) - 0.34375) < 1e-6)
})

test('parabola3D — chord + sag at mid swing (hand-computed)', () => {
  // anchor at origin, rope 10 along x: p0=(10,20,0), p1=(-10,20,0), dir=-y.
  // k(0.5) = 1.003256 (the peak key sits at t=0.50079, so 0.5 reads 1.00326,
  // 2.7e-5 below the key value) -> y = 20 - 10.0326 = 9.9674
  const k = swingPathCurve.evaluate(0.5)
  assert.ok(Math.abs(k - 1.0032827854) < 5e-5)
  const p = parabola3D(swingPathCurve,
    { x: 10, y: 20, z: 0 }, { x: -10, y: 20, z: 0 },
    { x: 0, y: -1, z: 0 }, 10, 0.5, 0, 5, 1)
  assert.ok(Math.abs(p.x) < 1e-9)
  assert.ok(Math.abs(p.y - (20 - k * 10)) < 1e-9)
  assert.ok(Math.abs(p.z) < 1e-9)
})

test('parabola3D — hard road clamp (softBlend saturated)', () => {
  // road 10 + margin 5 -> floor 15; sagged y 9.967 is 5.033 short -> y = 15.
  const p = parabola3D(swingPathCurve,
    { x: 10, y: 20, z: 0 }, { x: -10, y: 20, z: 0 },
    { x: 0, y: -1, z: 0 }, 10, 0.5, 10, 5, 1)
  assert.ok(Math.abs(p.y - 15) < 1e-9)
})

test('parabola3D — soft blend rises partially', () => {
  // floor 10.5: deficit 0.533, blend = 0.533 -> y = 9.967 + 0.533^2 = 10.2512
  const p = parabola3D(swingPathCurve,
    { x: 10, y: 20, z: 0 }, { x: -10, y: 20, z: 0 },
    { x: 0, y: -1, z: 0 }, 10, 0.5, 5.5, 5, 1)
  assert.ok(Math.abs(p.y - (9.9671721458 + 0.533 * 0.533)) < 1e-3)
})

test('parabola3D — t is clamped to [0,1]', () => {
  const p = parabola3D(swingPathCurve,
    { x: 10, y: 20, z: 0 }, { x: -10, y: 20, z: 0 },
    { x: 0, y: -1, z: 0 }, 10, -3, 0, 5, 1)
  assert.ok(Math.abs(p.x - 10) < 1e-9) // t=0 -> exactly p0, no sag
})

test('startSwing — rope measured, ground clearance applied, phase initialized', () => {
  const s = createSwingState()
  startSwing(s, { x: 0, y: 10, z: 0 }, { x: 0, y: 30, z: 0 }, 20)
  assert.ok(Math.abs(s.rope - 20) < 1e-9)      // 30-10
  assert.ok(Math.abs(s.angle - 1) < 1e-9)      // ropeDir straight up -> 1
  assert.equal(s.swinging, true)
  assert.ok(Math.abs(s.steerMax - 75) < 1e-9)  // maxSwingAngle serialized
  assert.ok(Math.abs(s.steerMin + 75) < 1e-9)
  // near the ground the rope is shortened by the 8-unit clearance rule
  const s2 = createSwingState()
  startSwing(s2, { x: 0, y: 2, z: 0 }, { x: 0, y: 12, z: 0 }, 0)
  assert.ok(Math.abs(s2.rope - 2) < 1e-9)      // 10 - (8-0)
})

test('stepSwing — angle integrates at the decompiled rate', () => {
  const s = createSwingState()
  startSwing(s, { x: 0, y: 10, z: 0 }, { x: 12, y: 22, z: 0 }, 20)
  const rope0 = s.rope
  const w = TUNE.angleWeightFloor + TUNE.angleWeightScale * Math.min(1, rope0 / 75)
  const rate0 = w * 0.75 * SERIALIZED.swingSpeed // speedCurve(0) = 0.75
  const angle0 = s.angle                          // dot(ropeDir, tetherFwd), here 0.7071
  const dt = 0.02
  let last = s.angle
  for (let i = 0; i < 10; i++) {
    const r = stepSwing(s, { x: 0, y: 10, z: 0 }, { x: 1, y: 0, z: 0 },
      { dir: { x: 0, y: 0, z: 0 }, mag: 0, dt, swingTime: 0 })
    assert.ok(s.angle < last)
    last = s.angle
    assert.ok(r.moveDelta.y < 0 || r.moveDelta.x !== 0) // moving toward the arc
  }
  const expected = angle0 - rate0 * dt * 10
  assert.ok(Math.abs(s.angle - expected) < 1e-9, `angle ${s.angle} vs ${expected}`)
})

test('stepSwing — tension rises and releases at 0.85 minus charge', () => {
  const s = createSwingState()
  startSwing(s, { x: 0, y: 10, z: 0 }, { x: 10, y: 20, z: 0 }, 20)
  let r = null
  for (let i = 0; i < 200; i++) {
    r = stepSwing(s, { x: 0, y: 10, z: 0 }, { x: 1, y: 0, z: 0 },
      { dir: { x: 0, y: 0, z: 0 }, mag: 0, dt: 0.02, swingTime: 0, jumpCharge: 0 })
  }
  assert.ok(r.tension > 0.85, `tension should pass the release threshold, got ${r.tension}`)
  assert.equal(r.released, true)
})

test('finalForce — speed scaling, floor, and cap (hand-computed)', () => {
  const s = createSwingState()
  s.speed = 20
  // |v|=20 in [10,45]: v = (0,20,0) * (0+0.1)*1*3 = (0,6,0)
  let v = finalForce(s, { x: 0, y: 1, z: 0 }, { x: 1, y: 0, z: 0 }, 0, 1)
  assert.ok(Math.abs(v.y - 6) < 1e-9 && Math.abs(v.x) < 1e-9)
  // below the 10 floor: replaced by fwd*20 + up*25, then scaled by 0.3
  s.speed = 5
  v = finalForce(s, { x: 0, y: 0.1, z: 0 }, { x: 1, y: 0, z: 0 }, 0, 1)
  assert.ok(Math.abs(v.x - 6) < 1e-9 && Math.abs(v.y - 7.5) < 1e-9)
  // cap: 200 -> 45 -> 13.5
  s.speed = 200
  v = finalForce(s, { x: 0, y: 1, z: 0 }, { x: 1, y: 0, z: 0 }, 0, 1)
  assert.ok(Math.abs(v.y - 13.5) < 1e-9)
})

test('StylePicker — no-repeat bag and hand alternation', () => {
  const styles = Array.from({ length: 13 }, (_, i) => ({ name: `Swing${i + 1}`, hand: i % 2 }))
  const picker = new StylePicker(styles)
  const seen = new Set()
  for (let i = 0; i < 13; i++) {
    const s = picker.next(() => 0.5) // deterministic RNG
    assert.ok(!seen.has(s.name), `style repeated inside one bag: ${s.name}`)
    seen.add(s.name)
  }
  assert.equal(seen.size, 13)
  // after ending on hand 1, the next style must not be hand 1
  picker.onEnd(1)
  assert.equal(picker.next().hand !== 1, true)
})

test('tuning constants match the bytes read from libil2cpp.so', () => {
  assert.equal(TUNE.speedMultBase, 0.9)
  assert.equal(TUNE.speedMultScale, 0.6)
  assert.equal(TUNE.angleWeightScale, -0.45)
  assert.equal(TUNE.parabolaDelta, 0.02)
  assert.equal(TUNE.launchCap, 45.0)
  assert.equal(TUNE.minLaunchForward, 20.0)
  assert.equal(TUNE.minLaunchUp, 25.0)
  assert.equal(TUNE.releaseBase, 0.85)
  assert.equal(TUNE.reswingCooldown, 0.4)
  assert.equal(TUNE.degToRad, 0.01745329238474369)
  assert.equal(SERIALIZED.maxSwingAngle, 75.0)
})

test('swingArcPoint — start and end of the chord sit at the anchor height', () => {
  const s = createSwingState()
  startSwing(s, { x: 0, y: 10, z: 0 }, { x: 0, y: 30, z: 0 }, 20)
  const fwd = { x: 1, y: 0, z: 0 }
  const a = swingArcPoint(s, 0, fwd, 0)
  const b = swingArcPoint(s, 1, fwd, 0)
  assert.ok(Math.abs(a.y - 30) < 1e-6)        // k(0)=0 -> anchor height
  // k(1) = -0.010249 (interpolated at t=1; the last key sits at t=1.00145)
  // -> dir.y*k*rope = +0.205 -> slightly above the anchor
  assert.ok(Math.abs(b.y - (30 - swingPathCurve.evaluate(1) * 20)) < 1e-9)
  assert.ok(b.y > 30 && b.y < 30.34)
})

test('stepSwing — the steering roll is the same gain the yaw integrates', () => {
  const s = createSwingState()
  startSwing(s, { x: 0, y: 10, z: 0 }, { x: 12, y: 22, z: 0 }, 20)
  // straight down the tether: gain = dot(fwd, dir) * 0.1 * 4 * 1 = 0.4
  const r = stepSwing(s, { x: 0, y: 10, z: 0 }, { x: 1, y: 0, z: 0 },
    { dir: { x: 1, y: 0, z: 0 }, mag: 1, dt: 0.02, swingTime: 0 })
  const gain = 0.4
  assert.ok(Math.abs(r.steerRoll - gain * TUNE.steerRollScale * TUNE.degToRad) < 1e-12,
    'roll = gain * 45 * degToRad (SwingMechanism 0xbcd5f8)')
  // and the yaw advanced by the same gain's half
  assert.ok(Math.abs(s.steerYaw - gain * 0.5) < 1e-12)
  // no steering: roll 0
  const s2 = createSwingState()
  startSwing(s2, { x: 0, y: 10, z: 0 }, { x: 12, y: 22, z: 0 }, 20)
  const q = stepSwing(s2, { x: 0, y: 10, z: 0 }, { x: 1, y: 0, z: 0 },
    { dir: { x: 0, y: 0, z: 0 }, mag: 0, dt: 0.02, swingTime: 0 })
  assert.equal(q.steerRoll, 0)
})
