// The bind re-aim's unit contract, on a synthetic two-error chain — the
// regression case the shipped validation missed: a leg whose thigh AND shin
// both splay, plus a 56° toe. The walk must land every canon segment on its
// canonical direction while keeping every source length EXACT (the first
// cut measured the child offset from the parent's already-moved position and
// rotated offsets by the accumulated turn, which compounds on such chains —
// measured on TASM2: toe ×3.2, shin +12%, ankles crossed), must pass an
// already-canonical bind through untouched, and must be idempotent:
// normalize(normalize(x)) == normalize(x).
import test from 'node:test'
import assert from 'node:assert/strict'
import {Bone, Matrix4, Quaternion, Vector3} from 'three'
import {normalizeBind} from '../src/player/bind-normalize.mjs'

const CANON = {
  upperleg_l: [-0.015, -0.548, 0], lowerleg_l: [-0.0113, -0.4216, -0.0307],
  upperleg_r: [0.0064, -0.5493, 0], lowerleg_r: [0.0049, -0.421, -0.0307],
  upperarm_l: [0.1982, -0.1982, 0], lowerarm_l: [0.2131, -0.2131, 0.1405]
}
const canonOf = name => new Vector3(...CANON[name]).normalize()

// [name, parent, position] — a TASM2-class splay: thigh 20° off plumb, the
// shin another ~17°, the toe 56°, and the _r side mirrored. The arm chain is
// already canonical (TASM2's arms measured canonical — which is exactly why
// the first cut's validation passed while its legs compounded).
const SPLAY = [
  ['root', null, [0, 0, 0]],
  ['hip', 'root', [0, 1.05, 0]],
  ['upperleg_l', 'hip', [0.05, 1.0, 0]],
  ['lowerleg_l', 'upperleg_l', [0.21, 0.567, 0]],      // seg (.16,-.433) ≈ 20°, .462
  ['foot_l', 'lowerleg_l', [0.355, 0.097, -0.03]],     // seg (.145,-.47)  ≈ 17°, .492
  ['ball_l', 'foot_l', [0.455, -0.053, 0.03]],         // seg (.1,-.15,.06) ≈ 56° off plumb
  ['upperleg_r', 'hip', [-0.05, 1.0, 0]],
  ['lowerleg_r', 'upperleg_r', [-0.21, 0.567, 0]],
  ['foot_r', 'lowerleg_r', [-0.355, 0.097, -0.03]],
  ['ball_r', 'foot_r', [-0.455, -0.053, 0.03]],
  ['upperarm_l', 'hip', [0.35, 1.45, 0]],
  ['lowerarm_l', 'upperarm_l', [0.65, 1.15, 0]],       // (.3,-.3) = canon 45°
  ['hand_l', 'lowerarm_l', [0.75, 1.05, 0.14]],
  ['index_01_l', 'hand_l', [0.79, 1.0, 0.2]]
]

function rig(spec) {
  const byName = new Map(), bones = []
  for (const [name, parent] of spec) {
    const b = new Bone(); b.name = name; byName.set(name, b); bones.push(b)
  }
  for (const [name, parent] of spec)
    if (parent) byName.get(parent).add(byName.get(name))
  // distinct non-identity frames, so the quats-carry path is really exercised
  const bind = spec.map(([name], i) => {
    const p = new Vector3(...spec.find(s => s[0] === name)[2])
    const q = new Quaternion().setFromAxisAngle(
      new Vector3(.3, .71, .11).normalize(), 0.37 + i * 0.53)
    return new Matrix4().compose(p, q, new Vector3(1, 1, 1))
  })
  return {bones, bind, byName}
}

const spot = (bind, i) => new Vector3().setFromMatrixPosition(bind[i])
const seg = (rig, a, b) => {
  const pa = spot(rig.bind, rig.bones.findIndex(x => x.name === a))
  const pb = spot(rig.bind, rig.bones.findIndex(x => x.name === b))
  return {from: pa, to: pb, len: pa.distanceTo(pb), dir: pb.clone().sub(pa).normalize()}
}
const maxDiff = (a, b) => {
  let m = 0
  for (let i = 0; i < a.length; i++)
    for (let j = 0; j < 16; j++) m = Math.max(m, Math.abs(a[i].elements[j] - b[i].elements[j]))
  return m
}

test('splayed two-error chain: canon directions, exact lengths, uncrossed ankles', () => {
  const r = rig(SPLAY)
  const before = {
    thigh: seg(r, 'upperleg_l', 'lowerleg_l').len,
    shin: seg(r, 'lowerleg_l', 'foot_l').len,
    toe: seg(r, 'foot_l', 'ball_l').len,
    upArm: seg(r, 'upperarm_l', 'lowerarm_l').len
  }
  normalizeBind(r.bones, r.bind)
  for (const [name, child] of [['upperleg_l', 'lowerleg_l'], ['lowerleg_l', 'foot_l']])
    assert.ok(seg(r, name, child).dir.dot(canonOf(name)) > 1 - 1e-9, name + ' direction canon')
  assert.ok(Math.abs(seg(r, 'upperleg_l', 'lowerleg_l').len - before.thigh) < 1e-6, 'thigh length exact')
  assert.ok(Math.abs(seg(r, 'lowerleg_l', 'foot_l').len - before.shin) < 1e-6, 'shin length exact (the +12% bug)')
  assert.ok(Math.abs(seg(r, 'foot_l', 'ball_l').len - before.toe) < 1e-6, 'toe length exact (the ×3.2 bug)')
  assert.ok(Math.abs(seg(r, 'upperarm_l', 'lowerarm_l').len - before.upArm) < 1e-6)
  const footL = spot(r.bind, r.bones.findIndex(b => b.name === 'foot_l'))
  const footR = spot(r.bind, r.bones.findIndex(b => b.name === 'foot_r'))
  assert.ok(footL.x > footR.x, 'ankles uncrossed (the crossed-feet bug)')
})

test('non-canon descendants (ball, hand) ride rigidly', () => {
  const r = rig(SPLAY)
  const toe0 = seg(r, 'foot_l', 'ball_l')
  normalizeBind(r.bones, r.bind)
  const toe1 = seg(r, 'foot_l', 'ball_l')
  assert.ok(Math.abs(toe0.len - toe1.len) < 1e-6, 'ball offset preserved')
  assert.ok(toe1.to.distanceTo(toe0.to) < 1.2, 'ball moved only as far as the foot re-aim carried it')
})

test('the ankle stops the turn: the foot subtree keeps its authored frames', () => {
  const r = rig(SPLAY)
  const at = n => r.bones.findIndex(b => b.name === n)
  const quatOf = m => { const p = new Vector3(), q = new Quaternion(), s = new Vector3()
    m.decompose(p, q, s); return q }
  const foot0 = quatOf(r.bind[at('foot_l')]), ball0 = quatOf(r.bind[at('ball_l')])
  const toe0 = spot(r.bind, at('ball_l')).sub(spot(r.bind, at('foot_l')))
  const ankle0 = spot(r.bind, at('foot_l')).clone()
  normalizeBind(r.bones, r.bind)
  assert.ok(quatOf(r.bind[at('foot_l')]).angleTo(foot0) < 1e-9,
    'the foot quat is the authored one (the rendered sole stays level)')
  assert.ok(quatOf(r.bind[at('ball_l')]).angleTo(ball0) < 1e-9,
    'the ball rides the foot untouched')
  const toe1 = spot(r.bind, at('ball_l')).sub(spot(r.bind, at('foot_l')))
  assert.ok(toe1.distanceTo(toe0) < 1e-9, 'the toe keeps its authored offset inside the foot')
  assert.ok(spot(r.bind, at('foot_l')).distanceTo(ankle0) > 1e-3,
    'the ankle still follows the re-aimed shin')
})

test('already-canonical bind passes through untouched', () => {
  const r = rig(SPLAY)
  normalizeBind(r.bones, r.bind)
  const snapshot = r.bind.map(m => m.clone())
  normalizeBind(r.bones, r.bind)
  assert.ok(maxDiff(snapshot, r.bind) < 1e-9, 'second pass is a no-op')
})

test('idempotent: normalize(normalize(x)) == normalize(x)', () => {
  const r = rig(SPLAY)
  normalizeBind(r.bones, r.bind)
  const once = r.bind.map(m => m.clone())
  normalizeBind(r.bones, r.bind)
  normalizeBind(r.bones, r.bind)
  assert.ok(maxDiff(once, r.bind) < 1e-9)
})

test('the skin IBM is rebuilt to match the new bind', () => {
  const r = rig(SPLAY)
  const inverses = r.bones.map(() => new Matrix4())
  normalizeBind(r.bones, r.bind, inverses)
  const I = new Matrix4()
  r.bind.forEach((m, i) => {
    const prod = m.clone().multiply(inverses[i])
    for (let j = 0; j < 16; j++)
      assert.ok(Math.abs(prod.elements[j] - I.elements[j]) < 1e-9, 'bind × inverse ≈ I @' + i)
  })
})

test('every rewritten bind matrix stays finite', () => {
  const r = rig(SPLAY)
  normalizeBind(r.bones, r.bind)
  for (const m of r.bind) for (const v of m.elements) assert.ok(Number.isFinite(v))
})
