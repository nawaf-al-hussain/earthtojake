// Stance-span probe: how wide is each pack's own bind, and how wide does
// the shipped idle actually render it? The stance constants in movement()
// are absolute metres tuned on the rook-class bind (canon hip half-span
// .09) — this probe measures each rig's own hips (the numbers movement()
// itself can see) beside the rendered stance, so the hip-relative fix is
// sized from data, not from a guess.
//   node scripts/stance-span-probe.mjs <id> [id...]
// With no ids, the canon tree rig is measured (the rook-class reference).
import {readFileSync} from 'node:fs'
import {Bone, Group, Matrix4, Quaternion, Vector2, Vector3, Vector4} from 'three'
import {MeshoptDecoder} from 'meshoptimizer/decoder'
import {movement} from '../src/player/movement.js'
import {normalizeBind} from '../src/player/bind-normalize.mjs'
import {tree} from '../src/crowd/rig-layout.js'

await MeshoptDecoder.ready

const V3 = () => new Vector3()

function uniforms() {
  const u = v => ({value: v})
  return {time: u(0), look: u(new Vector4()), motion: u(new Vector4()),
    recognition: u(new Vector3()), curlLag: u(new Vector3()),
    damp: u(new Vector2(-1e4, 0)), sun: u(V3().set(.26, .225, -.94).normalize()),
    paint: u(1), wind: u(.65), night: u(0), lit: u(1)}
}

function rigFromTable(bones, bind, table = {}) {
  const rig = new Group(); rig.name = 'armature'
  const parentOf = new Map()
  for (const b of bones) parentOf.set(b, b.parent && bones.includes(b.parent) ? b.parent : null)
  for (const b of bones) (parentOf.get(b) ?? rig).add(b)
  const root = new Group(); root.add(rig)
  const feet = [V3(), V3()], eyes = V3()
  const animate = movement({table: {bones, bind, ...table}, root, uniforms: uniforms(), feet, eyes})
  const action = (mode, speed, extra = {}) => ({mode, move: null,
    velocity: new Vector3(0, 0, speed), impact: 0, hand: 0, age: 0,
    paused: false, dive: false, windup: false, ...extra})
  return {bones, bind, rig, animate, action}
}

// The canon reference: the layout tree at identity, no pack at all —
// the shape rook-class and the crowd wire rigs ride.
function canonRig() {
  const names = Object.keys(tree)
  const bones = names.map(name => {const b = new Bone(); b.name = name; return b})
  bones.forEach(b => {
    const [parent, x, y, z] = tree[b.name]
    ;(parent ? bones[names.indexOf(parent)] : new Group()).add?.(b) ?? bones[0].parent?.add(b)
    b.position.set(x, y, z)
  })
  // rebuild cleanly (the loop above is awkward about the root)
  const rootBone = bones[0]
  for (const b of bones) {
    const [parent] = tree[b.name]
    if (parent) bones[names.indexOf(parent)].add(b)
  }
  rootBone.parent?.remove?.(rootBone)
  const rig = new Group(); rig.name = 'armature'; rig.add(rootBone)
  rootBone.updateMatrixWorld(true)
  const bind = bones.map(b => b.matrixWorld.clone())
  const root = new Group(); root.add(rootBone)
  const feet = [V3(), V3()], eyes = V3()
  const animate = movement({table: {bones, bind}, root, uniforms: uniforms(), feet, eyes})
  const action = (mode, speed, extra = {}) => ({mode, move: null,
    velocity: new Vector3(0, 0, speed), impact: 0, hand: 0, age: 0,
    paused: false, dive: false, windup: false, ...extra})
  return {bones, bind, rig, animate, action}
}

async function readPack(id) {
  const buf = readFileSync(`out/people/${id}.bin`)
  const size = buf.readUInt32LE(0)
  const {descriptor: d} = JSON.parse(buf.subarray(4, 4 + size).toString('utf8'))
  const block = buf.subarray(4 + size)
  const skin = d.skins[0]
  const v = d.bufferViews[d.accessors[skin.inverseBindMatrices].bufferView]
  const ext = v.extensions.EXT_meshopt_compression
  const src = new Uint8Array(block.buffer, block.byteOffset + ext.byteOffset, ext.byteLength)
  const stride = ext.byteStride ?? (v.byteLength / ext.count)
  const out = new Uint8Array(v.byteLength)
  MeshoptDecoder.decodeGltfBuffer(out, ext.count, stride, src, ext.mode, ext.filter ?? 'NONE')
  const ibm = new Float32Array(out.buffer, out.byteOffset, skin.joints.length * 16)

  const parentOf = new Map()
  d.nodes.forEach((n, i) => (n.children ?? []).forEach(c => parentOf.set(c, i)))
  const jointSet = new Set(skin.joints)
  const bones = [], boneByNode = new Map()
  for (const ni of skin.joints) {
    const b = new Bone(); b.name = d.nodes[ni].name
    boneByNode.set(ni, b); bones.push(b)
  }
  bones.forEach((b, i) => {
    const p = parentOf.get(skin.joints[i])
    const pb = p !== undefined && jointSet.has(p) ? boneByNode.get(p) : null
    ;(pb ?? new Group()).add?.(b) ?? bones[0]
  })
  const armature = new Group(); armature.name = 'armature'
  for (const b of bones) {
    const p = parentOf.get(skin.joints[bones.indexOf(b)])
    if (p === undefined || !jointSet.has(p)) armature.add(b)
    else boneByNode.get(p).add(b)
  }
  const bind = bones.map((_, i) => new Matrix4().fromArray(ibm, i * 16).invert())
  normalizeBind(bones, bind)

  const bindX = name => {
    const i = bones.findIndex(b => b.name === name)
    const p = new Vector3(), q = new Quaternion(), s = new Vector3()
    bind[i].decompose(p, q, s)
    return p
  }
  const hipY = bindX('hip').y
  const ground = Math.min(...['foot_l', 'foot_r', 'ball_l', 'ball_r'].map(j => bindX(j).y))
  const rig = rigFromTable(bones, bind, {pelvisY: +(hipY - ground).toFixed(4)})
  rig.meshBulk = await meshBulk(id)
  return rig
}

// The mesh's own bulk: the body the stance must read against. The packs
// ship unit-box normalized int16 vertices whose metre dequantization is
// baked into the skinning (nodeWorld·IBM is a uniform scale+shift at
// bind), so the hip band is measured through the same composite the
// runtime skins with. Venom-class reads wide, slim rips read narrow —
// skeletons all ride the same 57-joint bind and cannot tell them apart.
async function meshBulk(id, hipY) {
  const {readFile} = await import('node:fs/promises')
  const THREE_PATH = new URL('../node_modules/three/build/three.module.js', import.meta.url).pathname
  const T = await import(THREE_PATH)
  const {GLTFLoader} = await import(THREE_PATH.replace('build/three.module.js', 'examples/jsm/loaders/GLTFLoader.js'))
  const {MeshoptDecoder: Dec} = await import(new URL('../node_modules/meshoptimizer/meshopt_decoder.mjs', import.meta.url).pathname)
  const pack = await readFile(`out/people/${id}.bin`)
  const nl = pack.readUInt32LE(0)
  const {descriptor} = JSON.parse(pack.subarray(4, 4 + nl).toString())
  delete descriptor.images
  delete descriptor.textures
  for (const m of descriptor.materials ?? []) delete m.pbrMetallicRoughness?.baseColorTexture
  const bin = pack.subarray(4 + nl)
  const jsonStr = Buffer.from(JSON.stringify(descriptor))
  const jp = Buffer.concat([jsonStr, Buffer.alloc((4 - jsonStr.length % 4) % 4, 0x20)])
  const bp = Buffer.concat([bin, Buffer.alloc((4 - bin.length % 4) % 4)])
  const total = 12 + 8 + jp.length + 8 + bp.length
  const glb = Buffer.alloc(total)
  glb.write('glTF', 0, 'ascii'); glb.writeUInt32LE(2, 4); glb.writeUInt32LE(total, 8)
  glb.writeUInt32LE(jp.length, 12); glb.write('JSON', 16, 'ascii'); jp.copy(glb, 20)
  const off = 20 + jp.length
  glb.writeUInt32LE(bp.length, off); glb.write('BIN\0', off + 4, 'ascii'); bp.copy(glb, off + 8)
  return await new Promise((res, rej) => {
    new GLTFLoader().setMeshoptDecoder(Dec).parse(
      glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength), '',
      gltf => {
        const mesh = gltf.scene.getObjectByProperty('isSkinnedMesh', true)
        if (!mesh) return rej(Error(id + ': no SkinnedMesh'))
        const bones = mesh.skeleton.bones
        gltf.scene.updateMatrixWorld(true)
        const hip = bones.find(b => b.name === 'hip')
        const hipWorld = new T.Vector3(); hip.getWorldPosition(hipWorld)
        // The dequantization: nodeWorld·IBM at bind — uniform scale+shift.
        const eff = new T.Matrix4().multiplyMatrices(hip.matrixWorld,
          mesh.skeleton.boneInverses[bones.indexOf(hip)])
        const p = new T.Vector3(), q = new T.Quaternion(), s = new T.Vector3()
        eff.decompose(p, q, s)
        const k = s.x, t = p
        const pa = mesh.geometry.attributes.position
        const xs = []
        for (let i = 0; i < pa.count; i++) {
          const y = k * pa.getY(i) + t.y
          if (y > hipWorld.y - .06 && y < hipWorld.y + .12)
            xs.push(Math.abs(k * pa.getX(i) + t.x))
        }
        if (xs.length < 50) return res(null)
        xs.sort((a, b) => a - b)
        res({hipBandHalf: +xs[Math.floor(.9 * xs.length)].toFixed(4),
          k: +k.toFixed(4), verts: xs.length})
      }, rej)
  })
}

const P = (bones, name) => {
  const b = bones.find(x => x.name === name)
  return b ? new Vector3().setFromMatrixPosition(b.matrixWorld) : null
}

function measure(rig) {
  const {bones} = rig
  const span = side => {
    const l = P(bones, 'upperleg_l'), r = P(bones, 'upperleg_r')
    return l && r ? Math.abs(l.x - r.x) / 2 : null
  }
  const armSpan = side => {
    const l = P(bones, 'upperarm_l'), r = P(bones, 'upperarm_r')
    return l && r ? Math.abs(l.x - r.x) / 2 : null
  }
  const foot = side => {
    const l = P(bones, 'foot_l'), r = P(bones, 'foot_r')
    return l && r ? Math.abs(l.x - r.x) / 2 : null
  }
  const hand = side => {
    const l = P(bones, 'hand_l'), r = P(bones, 'hand_r')
    return l && r ? Math.abs(l.x - r.x) / 2 : null
  }
  return {hipHalf: span(), armHalf: armSpan(), footHalf: foot(), handHalf: hand()}
}

// The limb frame's roll: how the forearm's own coordinate frame sits about
// the limb axis at idle. Two rips whose binds point the same way but roll
// differently render the SAME aim constants with different wrist planes —
// the per-pack stiffness read in swings and tricks.
function frameRoll(rig, name) {
  const {bones, bind} = rig
  const i = bones.findIndex(b => b.name === name)
  if (i < 0) return null
  const q = new Quaternion()
  bind[i].decompose(new Vector3(), q, new Vector3())
  // The bone's own +Y axis (the layout convention's limb axis) in bind space
  const y = new Vector3(0, 1, 0).applyQuaternion(q)
  const x = new Vector3(1, 0, 0).applyQuaternion(q)
  // Roll about the limb axis relative to the world plane: the angle the
  // bone's local X sweeps from the horizontal
  const roll = +(Math.atan2(x.y, Math.hypot(x.x, x.z)) * 180 / Math.PI).toFixed(1)
  const yTilt = +(Math.acos(Math.min(1, Math.abs(y.y))) * 180 / Math.PI).toFixed(1)
  return {roll, yTilt}
}

const run = async id => {
  const rig = id === 'canon' ? canonRig() : await readPack(id)
  for (let f = 0; f < 240; f++) rig.animate(f / 60, 1 / 60, 0, f === 0, rig.action('ground', 0))
  rig.rig.updateMatrixWorld(true)
  const idle = measure(rig)
  const rolls = {}
  for (const n of ['upperarm_l', 'lowerarm_l', 'hand_l', 'upperleg_l', 'lowerleg_l', 'foot_l'])
    rolls[n] = frameRoll(rig, n)
  const walk = {footHalf: 0}
  for (let f = 0; f < 240; f++) {
    rig.animate((240 + f) / 60, 1 / 60, 2.54, false, rig.action('ground', 2.54))
    if (f % 6 === 0) {
      rig.rig.updateMatrixWorld(true)
      walk.footHalf = Math.max(walk.footHalf, measure(rig).footHalf ?? 0)
    }
  }
  rig.rig.updateMatrixWorld(true)
  return {id, hipHalf: +idle.hipHalf.toFixed(4), armHalf: +idle.armHalf.toFixed(4),
    idleFootHalf: +idle.footHalf.toFixed(4), idleHandHalf: +idle.handHalf.toFixed(4),
    walkFootHalf: +walk.footHalf.toFixed(4), meshBulk: rig.meshBulk?.hipBandHalf ?? null,
    rolls}
}

const rows = []
for (const id of process.argv.slice(2).length ? process.argv.slice(2) : ['canon'])
  rows.push(await run(id))
const pad = (v, n = 7) => String(v).padStart(n)
console.log('id'.padEnd(16), 'lowerarm roll/tilt', 'hand roll/tilt', 'upperleg roll', 'lowerleg roll', 'foot roll')
for (const r of rows) {
  const la = r.rolls?.lowerarm_l, ha = r.rolls?.hand_l, ul = r.rolls?.upperleg_l, ll = r.rolls?.lowerleg_l, ft = r.rolls?.foot_l
  console.log(r.id.padEnd(16),
    la ? la.roll + '/' + la.yTilt : '-',
    ha ? ha.roll + '/' + ha.yTilt : '-',
    ul ? String(ul.roll) : '-',
    ll ? String(ll.roll) : '-',
    ft ? String(ft.roll) : '-')
}
