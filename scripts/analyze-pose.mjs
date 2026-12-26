// Offline poser: load a shipped pack, rebuild its layout skeleton exactly as
// the game's skeleton() does, run the real movement() at idle / walk / swing,
// and measure where the limbs actually point — the numbers behind the
// "pins in armpits" / "legs spread" / "stiff hips" reads.
//   node scripts/analyze-pose.mjs <id> [id...]
import {readFileSync} from 'node:fs'
import {Bone, Group, Matrix4, Quaternion, Vector2, Vector3, Vector4} from 'three'
import {MeshoptDecoder} from 'meshoptimizer/decoder'
import {movement} from '../src/player/movement.js'
// The re-aim pass itself is imported from the shipped module — the poser
// measures what actually ships, never a private copy of it.
import {normalizeBind} from '../src/player/bind-normalize.mjs'

await MeshoptDecoder.ready

const V = () => new Vector3()
const DOWN = new Vector3(0, -1, 0)
const deg = r => Math.acos(Math.min(1, Math.max(-1, r))) * 180 / Math.PI

// The re-aim pass (the Carla-class canonical limb directions, the
// parents-first walk) lives in src/player/bind-normalize.mjs — see there.
// NO_NORM=1 runs the pack's shipped binds for the original-bind baseline.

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
  // The pack's own standing pelvis height, ground→hip in the bind — what
  // the loader records for movement()'s guarded pelvis read (the .923
  // default stays for tables that carry none).
  const bindY = name => {
    const i = bones.findIndex(b => b.name === name)
    if (i < 0) return null
    const p = new Vector3(), q = new Quaternion(), s = new Vector3()
    bind[i].decompose(p, q, s)
    return Number.isFinite(p.y) ? p.y : null
  }
  const hipY = bindY('hip')
  const ground = Math.min(...['foot_l', 'foot_r', 'ball_l', 'ball_r'].map(bindY).filter(v => v !== null))
  const pelvisY = hipY !== null && Number.isFinite(ground) ? +(hipY - ground).toFixed(4) : undefined

  const uniforms = {
    look: {value: new Vector4()}, motion: {value: new Vector4()},
    recognition: {value: new Vector3()}, flow: {value: new Vector3()},
    curlLag: {value: new Vector3()}, damp: {value: new Vector2(-1e4, 0)},
    time: {value: 0}, sun: {value: V().set(.26, .225, -.94).normalize()},
    paint: {value: 1}, wind: {value: .65}, night: {value: 0}, lit: {value: 1}
  }
  const feet = [V(), V()], eyes = V()
  const animate = movement({table: {bones, bind, pelvisY}, root: rig, uniforms, feet, eyes})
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
    shinL: dirAngle(g.lowerleg_l, g.foot_l), shinR: dirAngle(g.lowerleg_r, g.foot_r),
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
  // Bind-space leg chain audit: the leg IK reads its proportions
  // (upper/lower = thigh/shin) and movement()'s toe write reads the ball's
  // bind offset straight off these — the re-aim must preserve every length
  // exactly while landing the canon directions (shin was the blind spot
  // that hid the compounding walk).
  const hip = spot(idx('hip'))
  return {
    bindArmL: pair('upperarm_l', 'lowerarm_l'), bindArmR: pair('upperarm_r', 'lowerarm_r'),
    bindThighL: pair('upperleg_l', 'lowerleg_l'), bindThighR: pair('upperleg_r', 'lowerleg_r'),
    bindShinL: pair('lowerleg_l', 'foot_l'), bindShinR: pair('lowerleg_r', 'foot_r'),
    bindToeL: pair('foot_l', 'ball_l'),
    upperarmLen: len('upperarm_l', 'lowerarm_l'), forearmLen: len('lowerarm_l', 'hand_l'),
    thighLen: len('upperleg_l', 'lowerleg_l'), calfLen: len('lowerleg_l', 'foot_l'),
    toeLen: len('foot_l', 'ball_l'),
    hipBindY: hip ? +hip.y.toFixed(3) : null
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
    'bindThigh', String(r.bindThighL).padStart(5), 'bindShin', String(r.bindShinL).padStart(5),
    'bindToe', String(r.bindToeL).padStart(5) + '@' + r.toeLen,
    'thighLen', r.thighLen, 'calfLen', r.calfLen,
    'idleArm', String(i.armL).padStart(5), '/', String(i.armR).padStart(5),
    'handGap', String(i.handGap).padStart(5),
    'walkArm', w.armMin + '-' + w.armMax,
    'thigh', String(i.thighL).padStart(5), 'shin', String(i.shinL).padStart(5),
    'wThigh', w.thighMin + '-' + w.thighMax,
    'stance', String(i.stance).padStart(5),
    'hipY', String(i.hipY).padStart(5),
    'swThigh', String(s.thighL).padStart(5), 'swStance', String(s.stance).padStart(5),
    r.error ? ' ERROR: ' + r.error : '')
}
import {writeFileSync} from 'node:fs'
writeFileSync('/tmp/pose-metrics.json', JSON.stringify(rows, null, 1))
if (process.env.DUMP_JOINTS) writeFileSync(process.env.DUMP_JOINTS, JSON.stringify(dumps, null, 1))
