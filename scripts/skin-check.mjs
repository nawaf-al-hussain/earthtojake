// Skin-check: pose the shipped pack offline (bind normalized, movement idle)
// and skin the actual mesh vertices with (a) the ORIGINAL inverse binds and
// (b) the rebuilt ones — finding which side shreds, and where.
import {readFileSync} from 'node:fs'
import {Bone, Group, Matrix4, Quaternion, Vector2, Vector3, Vector4} from 'three'
import {MeshoptDecoder} from 'meshoptimizer/decoder'
import {movement} from '../src/player/movement.js'
import {normalizeBind} from '../src/player/bind-normalize.mjs'

await MeshoptDecoder.ready

function readPack(path) {
  const buf = readFileSync(path)
  const size = buf.readUInt32LE(0)
  return {d: JSON.parse(buf.subarray(4, 4 + size).toString('utf8')).descriptor, block: buf.subarray(4 + size)}
}
function decodeView(d, block, viewIndex) {
  const v = d.bufferViews[viewIndex]
  const e = v.extensions.EXT_meshopt_compression
  const src = new Uint8Array(block.buffer, block.byteOffset + e.byteOffset, e.byteLength)
  const out = new Uint8Array(v.byteLength)
  MeshoptDecoder.decodeGltfBuffer(out, e.count, e.byteStride ?? (v.byteLength / e.count), src, e.mode, e.filter ?? 'NONE')
  return out
}

const id = process.argv[2] ?? 'spidervenom'
const {d, block} = readPack(`out/people/${id}.bin`)
const skin = d.skins[0]
const ibmAcc = d.accessors[skin.inverseBindMatrices]
const ibmRaw = decodeView(d, block, ibmAcc.bufferView)
const nJ = skin.joints.length
const origInverse = new Float32Array(ibmRaw.buffer, ibmRaw.byteOffset, nJ * 16)

const prim = d.meshes[0].primitives[0]
const accView = name => d.bufferViews[d.accessors[prim.attributes[name]].bufferView]
const posAcc = d.accessors[prim.attributes.POSITION]
const posRaw = decodeView(d, block, posAcc.bufferView)
// quantized packs store normalized SHORT positions (KHR_meshopt_quantization)
const posI16 = posAcc.componentType === 5122
  ? new Int16Array(posRaw.buffer, posRaw.byteOffset, posAcc.count * 3) : null
const pos = new Float32Array(posAcc.count * 3)
for (let i = 0; i < pos.length; i++) pos[i] = posI16 ? Math.max(posI16[i] / 32767, -1) : posRaw[i]
const jntAcc = d.accessors[prim.attributes.JOINTS_0]
const jntRaw = decodeView(d, block, jntAcc.bufferView)
const jnts = jntAcc.componentType === 5123 ? new Uint16Array(jntRaw.buffer, jntRaw.byteOffset, jntAcc.count * 4)
  : new Uint8Array(jntRaw.buffer, jntRaw.byteOffset, jntAcc.count * 4)
const wgtAcc = d.accessors[prim.attributes.WEIGHTS_0]
const wgtRaw = decodeView(d, block, wgtAcc.bufferView)
const wgts = wgtAcc.componentType === 5126
  ? new Float32Array(wgtRaw.buffer, wgtRaw.byteOffset, wgtAcc.count * 4)
  : new Uint8Array(wgtRaw.buffer, wgtRaw.byteOffset, wgtAcc.count * 4)
const wgtAt = (i, k) => wgtAcc.componentType === 5126 ? wgts[i * 4 + k] : wgts[i * 4 + k] / 255

// the rig: same build as analyze-pose
const parentOf = new Map()
d.nodes.forEach((n, i) => (n.children ?? []).forEach(c => parentOf.set(c, i)))
const jointSet = new Set(skin.joints)
const bones = [], byNode = new Map()
const rig = new Group(); rig.name = 'armature'
for (const ni of skin.joints) { const b = new Bone(); b.name = d.nodes[ni].name; byNode.set(ni, b); bones.push(b) }
bones.forEach((b, i) => {
  const p = parentOf.get(skin.joints[i])
  const pb = p !== undefined && jointSet.has(p) ? byNode.get(p) : null
  ;(pb ?? rig).add(b)
})
const bind = bones.map((_, i) => new Matrix4().fromArray(origInverse, i * 16).invert())
// root bind inspection
const rootIdx = bones.findIndex(b => !b.parent || !bones.includes(b.parent))
const rp = new Vector3(), rq = new Quaternion(), rs = new Vector3()
bind[rootIdx].decompose(rp, rq, rs)
console.log('root bone', bones[rootIdx].name, 'bind p', rp.toArray().map(v => +v.toFixed(3)).join(','),
  'q', rq.toArray().map(v => +v.toFixed(3)).join(','), 's', rs.x)
// rebuild the inverses exactly as the runtime factory does
const rebuiltInverseM = bind.map(m => m.clone().invert())  // what the runtime writes
normalizeBind(bones, bind, rebuiltInverseM)
const rebuiltInverse = new Float32Array(nJ * 16)
rebuiltInverseM.forEach((m, i) => m.toArray().forEach((v, k) => { rebuiltInverse[i * 16 + k] = v }))

const uniforms = {look: {value: new Vector4()}, motion: {value: new Vector4()},
  recognition: {value: new Vector3()}, flow: {value: new Vector3()}, curlLag: {value: new Vector3()},
  damp: {value: new Vector2(-1e4, 0)}, time: {value: 0}, sun: {value: new Vector3(.26, .225, -.94).normalize()},
  paint: {value: 1}, wind: {value: .65}, night: {value: 0}, lit: {value: 1}}
const feet = [new Vector3(), new Vector3()], eyes = new Vector3()
const animate = movement({table: {bones, bind}, root: rig, uniforms, feet, eyes})
const action = () => ({mode: 'ground', move: null, velocity: new Vector3(), impact: 0, hand: 0,
  age: 0, paused: false, dive: false, windup: false})
for (let f = 0; f < 240; f++) animate(f / 60, 1 / 60, 0, f === 0, action())
rig.updateMatrixWorld(true)

const bmat = bones.map(b => b.matrixWorld.clone())
const v = new Vector3()
function skinStats(inv) {
  let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9, minZ = 1e9, maxZ = -1e9, bad = 0
  const m = new Matrix4(), out = []
  for (let i = 0; i < posAcc.count; i++) {
    v.set(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]).setScalar(0)
    let x = 0, y = 0, z = 0
    for (let k = 0; k < 4; k++) {
      const w = wgtAt(i, k)
      if (w < 1e-4) continue
      const bi = jnts[i * 4 + k]
      m.multiplyMatrices(bmat[bi], new Matrix4().fromArray(inv, bi * 16))
      x += w * ((m.elements[0] * pos[i * 3] + m.elements[4] * pos[i * 3 + 1] + m.elements[8] * pos[i * 3 + 2] + m.elements[12]))
      y += w * (m.elements[1] * pos[i * 3] + m.elements[5] * pos[i * 3 + 1] + m.elements[9] * pos[i * 3 + 2] + m.elements[13])
      z += w * (m.elements[2] * pos[i * 3] + m.elements[6] * pos[i * 3 + 1] + m.elements[10] * pos[i * 3 + 2] + m.elements[14])
    }
    if (!Number.isFinite(x + y + z)) { bad++; continue }
    minX = Math.min(minX, x); maxX = Math.max(maxX, x)
    minY = Math.min(minY, y); maxY = Math.max(maxY, y)
    minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z)
  }
  return {bbox: [minX, maxX, minY, maxY, minZ, maxZ].map(n => +n.toFixed(2)), bad}
}
console.log('original IBM :', JSON.stringify(skinStats(origInverse)))
console.log('rebuilt IBM  :', JSON.stringify(skinStats(rebuiltInverse)))
