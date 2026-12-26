// Offline poser: load a shipped pack, rebuild its layout skeleton exactly as
// the game's skeleton() does, run the real movement() at idle / walk / swing,
// and measure where the limbs actually point — the numbers behind the
// "pins in armpits" / "legs spread" / "stiff hips" reads.
//   node scripts/analyze-pose.mjs <id> [id...]
import {readFileSync} from 'node:fs'
import {Bone, Group, Matrix4, Quaternion, Vector2, Vector3, Vector4} from 'three'
import {MeshoptDecoder} from 'meshoptimizer/decoder'
import {movement} from '../src/player/movement.js'

await MeshoptDecoder.ready

const V = () => new Vector3()
const DOWN = new Vector3(0, -1, 0)
const deg = r => Math.acos(Math.min(1, Math.max(-1, r))) * 180 / Math.PI

// The Carla-class canonical bind: world segment directions measured from
// tam's shipped bind — the convention movement()'s aims were tuned on
// (upperarm 45° out-down with zero forward, legs plumb). The r side mirrors x.
const CANON = {
  upperarm_l: [0.1982, -0.1982, 0], lowerarm_l: [0.2131, -0.2131, 0.1405],
  hand_l: [0.049, -0.0507, 0.066], upperleg_l: [-0.015, -0.548, 0],
  lowerleg_l: [-0.0113, -0.4216, -0.0307],
  upperarm_r: [-0.1977, -0.1977, 0], lowerarm_r: [-0.2065, -0.2065, 0.1362],
  hand_r: [-0.0473, -0.0499, 0.0676], upperleg_r: [0.0064, -0.5493, 0],
  lowerleg_r: [0.0049, -0.421, -0.0307]
}

// Re-aim a rig's bind onto the canonical limb directions: walk parents-first,
// measure each limb bone's own segment (toward its named child) from the
// bind, rotate it onto the canonical with a shortest-arc turn, and carry the
// composed turn down the whole subtree (twists, hands and fingers ride
// rigidly). Tam-class binds are near-identity deltas; imported rips get
// their 54-71° arm binds and wide-stride thigh binds re-aimed onto the
// convention the aims were tuned on.
const CANON_CHILD = {upperarm: 'lowerarm', lowerarm: 'hand', hand: 'index_01',
  upperleg: 'lowerleg', lowerleg: 'foot'}

function normalizeBind(bones, bind) {
  const idx = new Map(bones.map((b, i) => [b, i]))
  const kids = new Map(bones.map(b => [b, []]))
  const roots = []
  for (const b of bones) {
    const p = b.parent && idx.has(b.parent) ? b.parent : null
    if (p) kids.get(p).push(b)
    else roots.push(b)
  }
  const parts = i => {
    const p = new Vector3(), q = new Quaternion(), s = new Vector3()
    bind[i].decompose(p, q, s)
    return {p, q, s}
  }
  const walk = (b, here, delta) => {
    let total = delta
    const base = b.name.replace(/_[lr]$/, '')
    const side = b.name.slice(-1)
    const childName = CANON_CHILD[base] + '_' + side
    const child = (kids.get(b) ?? []).find(c => c.name === childName)
    const canon = CANON[b.name]
    if (canon && child && here) {
      const ci = idx.get(child)
      const {p: pc} = parts(ci)
      const cur = pc.clone().sub(here)
      if (cur.lengthSq() > 1e-10) {
        const seg = new Quaternion().setFromUnitVectors(cur.normalize(),
          new Vector3(...canon).normalize())
        total = seg.multiply(delta.clone())
      }
    }
    for (const c of kids.get(b) ?? []) {
      const ci = idx.get(c)
      const {p: pc, q: qc, s: sc} = parts(ci)
      const off = pc.clone().sub(here).applyQuaternion(total)
      bind[ci].compose(here.clone().add(off), total.clone().multiply(qc), sc)
      walk(c, here.clone().add(off), total)
    }
  }
  for (const r of roots) {
    const {p} = parts(idx.get(r))
    walk(r, p.clone(), new Quaternion())
  }
}

function readPack(path) {
  const buf = readFileSync(path)
  const size = buf.readUInt32LE(0)
  const {descriptor: d} = JSON.parse(buf.subarray(4, 4 + size).toString('utf8'))
  return {d, block: buf.subarray(4 + size)}
}

// Decode one meshop-compressed bufferView (the extension stores the
// compressed bytes back in buffer 0, at ext.byteOffset).
function decodeView(d, block, viewIndex) {
  const v = d.bufferViews[viewIndex]
  const ext = v.extensions.EXT_meshopt_compression
  const src = new Uint8Array(block.buffer, block.byteOffset + ext.byteOffset, ext.byteLength)
  const stride = ext.byteStride ?? (v.byteLength / ext.count)
  const out = new Uint8Array(v.byteLength)
  MeshoptDecoder.decodeGltfBuffer(out, ext.count, stride, src, ext.mode, ext.filter ?? 'NONE')
  return out
}

function buildRig(id) {
  const {d, block} = readPack(`out/people/${id}.bin`)
  const skin = d.skins[0]
  const ibmRaw = decodeView(d, block, d.accessors[skin.inverseBindMatrices].bufferView)
  const ibm = new Float32Array(ibmRaw.buffer, ibmRaw.byteOffset, skin.joints.length * 16)

  const parentOf = new Map()
  d.nodes.forEach((n, i) => (n.children ?? []).forEach(c => parentOf.set(c, i)))
  const jointSet = new Set(skin.joints)

  const bones = [], boneByNode = new Map()
  const rig = new Group(); rig.name = 'armature'
  for (const ni of skin.joints) {
    const b = new Bone(); b.name = d.nodes[ni].name
    boneByNode.set(ni, b); bones.push(b)
  }
  bones.forEach((b, i) => {
    const p = parentOf.get(skin.joints[i])
    const pb = p !== undefined && jointSet.has(p) ? boneByNode.get(p) : null
    ;(pb ?? rig).add(b)
  })

  // bind world matrices (IBM inverted), order-matched to `bones`
  const bind = bones.map((_, i) => new Matrix4().fromArray(ibm, i * 16).invert())
  // The fix under test: re-aim the bind onto the Carla-class canonical limb
  // directions before the solver sees it. NO_NORM=1 runs the shipped binds.
  if (!process.env.NO_NORM) normalizeBind(bones, bind)

  const uniforms = {
    look: {value: new Vector4()}, motion: {value: new Vector4()},
    recognition: {value: new Vector3()}, flow: {value: new Vector3()},
    curlLag: {value: new Vector3()}, damp: {value: new Vector2(-1e4, 0)},
    time: {value: 0}, sun: {value: V().set(.26, .225, -.94).normalize()},
    paint: {value: 1}, wind: {value: .65}, night: {value: 0}, lit: {value: 1}
  }
  const feet = [V(), V()], eyes = V()
  const animate = movement({table: {bones, bind}, root: rig, uniforms, feet, eyes})
  const action = (mode, speed, extra = {}) => ({mode, move: null,
    velocity: new Vector3(0, 0, speed), impact: 0, hand: 0, age: 0,
    paused: false, dive: false, windup: false, ...extra})
  return {bones, bind, rig, animate, action}
}

const P = (bones, name) => {
  const b = bones.find(x => x.name === name)
  return b ? new Vector3().setFromMatrixPosition(b.matrixWorld) : null
}
const dirAngle = (a, b) => {
  if (!a || !b) return null
  const d = b.clone().sub(a).normalize()
  return +deg(d.dot(DOWN)).toFixed(1)   // 0 = straight down, 90 = horizontal
}

function measure(bones) {
  const g = {}
  for (const n of ['hip', 'shoulder_l', 'upperarm_l', 'lowerarm_l', 'hand_l',
    'upperarm_r', 'lowerarm_r', 'hand_r', 'upperleg_l', 'lowerleg_l', 'foot_l', 'foot_r',
    'upperleg_r', 'lowerleg_r', 'head']) g[n] = P(bones, n)
  if (process.env.DEBUG_NAMES) {
    const miss = Object.entries(g).filter(([, v]) => !v).map(([k]) => k)
    if (miss.length) console.error('measure missing:', miss.join(','),
      '| names sample:', bones.filter(b => /_r$/.test(b.name)).map(b => JSON.stringify(b.name)).slice(0, 6).join(','))
    for (const k of ['upperarm_r', 'lowerarm_r', 'upperarm_l', 'lowerarm_l'])
      console.error('  g.' + k, JSON.stringify(g[k]?.toArray().map(v => +v.toFixed(3))))
  }
  const handGap = g.hand_l && g.hand_r ? +g.hand_l.distanceTo(g.hand_r).toFixed(2) : null
  const stance = g.foot_l && g.foot_r ? +(g.foot_l.x - g.foot_r.x).toFixed(2) : null
  return {
    armL: dirAngle(g.upperarm_l, g.lowerarm_l), armR: dirAngle(g.upperarm_r, g.lowerarm_r),
    thighL: dirAngle(g.upperleg_l, g.lowerleg_l), thighR: dirAngle(g.upperleg_r, g.lowerleg_r),
    handGap, stance, hipY: g.hip ? +g.hip.y.toFixed(2) : null,
    shoulderX: g.upperarm_l ? +g.upperarm_l.x.toFixed(3) : null
  }
}

function bindMetrics(bind, bones) {
  const spot = i => new Vector3().setFromMatrixPosition(bind[i])
  const idx = name => bones.findIndex(b => b.name === name)
  const pair = (a, b) => {
    const pa = spot(idx(a)), pb = spot(idx(b))
    return pa && pb ? dirAngle(pa, pb) : null
  }
  const len = (a, b) => {
    const pa = spot(idx(a)), pb = spot(idx(b))
    return pa && pb ? +pa.distanceTo(pb).toFixed(3) : null
  }
  return {
    bindArmL: pair('upperarm_l', 'lowerarm_l'), bindArmR: pair('upperarm_r', 'lowerarm_r'),
    bindThighL: pair('upperleg_l', 'lowerleg_l'),
    upperarmLen: len('upperarm_l', 'lowerarm_l'), forearmLen: len('lowerarm_l', 'hand_l'),
    thighLen: len('upperleg_l', 'lowerleg_l'), calfLen: len('lowerleg_l', 'foot_l')
  }
}

const run = id => {
  const rig = buildRig(id)
  if (process.env.DEBUG_NAMES) {
    const names = rig.bones.map(b => b.name)
    console.error(id, 'bones', names.length,
      'upperarm_r?', names.includes('upperarm_r'),
      'lowerarm_r?', names.includes('lowerarm_r'),
      'sample:', names.slice(20, 40).join(','))
  }
  const out = {id, ...bindMetrics(rig.bind, rig.bones)}
  try {
    // settle to idle: 4 s
    for (let f = 0; f < 240; f++) rig.animate(f / 60, 1 / 60, 0, f === 0, rig.action('ground', 0))
    rig.rig.updateMatrixWorld(true)
    if (process.env.DEBUG_NAN) {
      const bad = []
      for (const b of rig.bones) {
        const p = new Vector3().setFromMatrixPosition(b.matrixWorld)
        if (!Number.isFinite(p.x + p.y + p.z)) bad.push(b.name + '@pos')
        if (!Number.isFinite(b.quaternion.x + b.quaternion.y + b.quaternion.z + b.quaternion.w))
          bad.push(b.name + '@q')
      }
      console.error('NaN bones after idle:', bad.slice(0, 20).join(', ') || 'none')
    }
    Object.assign(out, {idle: measure(rig.bones)})
    // walk 4 s, sampling the stride
    const walk = {armMin: 180, armMax: 0, thighMin: 180, thighMax: 0, gapMin: 9, gapMax: 0}
    for (let f = 0; f < 240; f++) {
      rig.animate((240 + f) / 60, 1 / 60, 2.54, false, rig.action('ground', 2.54))
      if (f % 6 === 0) {
        rig.rig.updateMatrixWorld(true)
        const m = measure(rig.bones)
        walk.armMin = Math.min(walk.armMin, m.armL ?? 180); walk.armMax = Math.max(walk.armMax, m.armL ?? 0)
        walk.thighMin = Math.min(walk.thighMin, Math.min(m.thighL ?? 180, m.thighR ?? 180))
        walk.thighMax = Math.max(walk.thighMax, Math.max(m.thighL ?? 0, m.thighR ?? 0))
        walk.gapMin = Math.min(walk.gapMin, m.handGap ?? 9); walk.gapMax = Math.max(walk.gapMax, m.handGap ?? 0)
      }
    }
    out.walk = walk
    // swing 2 s
    for (let f = 0; f < 120; f++)
      rig.animate((480 + f) / 60, 1 / 60, 5, false, rig.action('swing', 5, {hand: 1}))
    rig.rig.updateMatrixWorld(true)
    out.swing = measure(rig.bones)
  } catch (e) {
    out.error = e.message.slice(0, 140)
  }

  if (process.env.DUMP_JOINTS) {
    const names = ['hip','spine_03','head','shoulder_l','shoulder_r','upperarm_l','upperarm_r',
      'lowerarm_l','lowerarm_r','hand_l','hand_r','upperleg_l','upperleg_r','lowerleg_l',
      'lowerleg_r','foot_l','foot_r']
    const grab = () => {
      rig.rig.updateMatrixWorld(true)
      const o = {}
      for (const n of names) {
        const b = rig.bones.find(x => x.name === n)
        if (b) { const p = new Vector3().setFromMatrixPosition(b.matrixWorld); o[n] = [+p.x.toFixed(3), +p.y.toFixed(3), +p.z.toFixed(3)] }
      }
      return o
    }
    const store = {}
    for (let f = 0; f < 240; f++) rig.animate(f / 60, 1 / 60, 0, f === 0, rig.action('ground', 0))
    store.idle = grab()
    for (let f = 0; f < 120; f++) rig.animate((480 + f) / 60, 1 / 60, 5, false, rig.action('swing', 5, {hand: 1}))
    store.swing = grab()
    dumps[id] = store
  }
  return out
}

const ids = process.argv.slice(2)
const rows = [], dumps = {}
for (const id of ids) {
  const r = run(id)
  rows.push(r)
  const i = r.idle ?? {}, w = r.walk ?? {}, s = r.swing ?? {}
  console.log(
    r.id.padEnd(22),
    'bindArm', String(r.bindArmL).padStart(5),
    'idleArm', String(i.armL).padStart(5), '/', String(i.armR).padStart(5),
    'handGap', String(i.handGap).padStart(5),
    'walkArm', w.armMin + '-' + w.armMax,
    'thigh', String(i.thighL).padStart(5), 'wThigh', w.thighMin + '-' + w.thighMax,
    'stance', String(i.stance).padStart(5),
    'hipY', String(i.hipY).padStart(5),
    'swThigh', String(s.thighL).padStart(5), 'swStance', String(s.stance).padStart(5),
    r.error ? ' ERROR: ' + r.error : '')
}
import {writeFileSync} from 'node:fs'
writeFileSync('/tmp/pose-metrics.json', JSON.stringify(rows, null, 1))
if (process.env.DUMP_JOINTS) writeFileSync(process.env.DUMP_JOINTS, JSON.stringify(dumps, null, 1))
