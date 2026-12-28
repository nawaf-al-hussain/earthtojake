// Import-vs-native diagnostics — the residual-stiffness discriminating tests.
//
// The external review's Q1 table, adapted to our shipped harness: load each
// pack through the shipped loader path (GLTFLoader + Meshopt, textures
// stripped), build its cutting table, replay the shipped movement()/dance()
// states on the pack's own tree, and measure:
//
//   A. the joint matrix — per joint, dominant-vertex count and total skin
//      weight (from the pack's JOINTS_0/WEIGHTS_0) against RMS local angular
//      speed per replayed state. Flags driven-but-weightless and
//      weighted-but-undriven joints (the two failure classes already seen on
//      digits and twist).
//   B. the reach histogram — per leg and arm per state, achieved
//      |root→end| ÷ chain length; share of frames ≥.98 is a locked-straight
//      limb (metre-valued targets on differently sized limbs).
//   C. the weight-blend band — for each bend pair (shoulder, elbow, knee,
//      waist, hip), vertices split .1–.9 across the pair and their axial
//      spread ÷ bone length (blend width vs the native reference).
//   D. density — vertices, weighted-joint count, 1-influence share.
//
//   node scripts/import-diagnostics.mjs <pack.bin>... [--json <out>] [--frames N]
//
// Read-only: loads packs, runs the shipped modules in memory, writes nothing
// into the tree unless --json names a path outside it. No runtime change.
import {readFileSync} from 'node:fs'
import {writeFileSync} from 'node:fs'
import {Group, Vector2, Vector3, Vector4, Quaternion} from 'three'
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js'
import {MeshoptDecoder} from 'meshoptimizer'
import {normalizeBind} from '../src/player/bind-normalize.mjs'
import {movement} from '../src/player/movement.js'
import {director} from '../src/player/phases.js'
import {dance} from '../src/player/dance.js'

await MeshoptDecoder.ready

const V = (x, y, z) => new Vector3(x, y, z)
const arg = process.argv.slice(2)
const packs = []; let jsonPath = null; let FRAMES = 300
for (let i = 0; i < arg.length; i++) {
  if (arg[i] === '--json') jsonPath = arg[++i]
  else if (arg[i] === '--frames') FRAMES = +arg[++i]
  else packs.push(arg[i])
}
const DT = 1 / 60

// --- the air/ground state factory (the same shape test/real-rig.js drives) --
const state = extra => ({mode: 'air', age: 0, dive: false, touchdown: Infinity,
  clearance: 150, velocity: V(0, -9, 14), speed: 0, hand: 0, anchor: null,
  tension: 0, catchAge: Infinity, catchSpeed: 0, impact: 0, windup: false,
  wetTouch: false, move: null, moveAge: 0, hoist: null, holdDist: 0,
  runWall: null, wall: null, releaseQuality: 0, releaseRise: 0, sample: null,
  grade: null, support: null, beam: null, water: null, ...extra})

// --- pack container → three asset (the shipped person()/model() path) -------
// out/people/<id>.bin is: u32 LE JSON length, {descriptor:<glTF doc>}, then
// the binary block. The block feeds GLTFLoader's buffer cache (the
// scene-buffer plugin in src/load.js); MeshoptDecoder decompresses the views.
// Textures/materials are stripped headless (real-rig.js's own trick).
async function loadPack(path) {
  const file = readFileSync(path)
  const size = file.readUInt32LE(0)
  const {descriptor} = JSON.parse(file.toString('utf8', 4, 4 + size))
  const block = file.buffer.slice(file.byteOffset + 4 + size)
  delete descriptor.images; delete descriptor.textures; delete descriptor.samplers
  delete descriptor.materials; delete descriptor.animations
  for (const m of descriptor.meshes ?? []) for (const p of m.primitives) delete p.material
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
  loader.register(parser => ({
    name: 'scene-buffer',
    beforeRoot() {parser.cache.add('buffer:0', Promise.resolve(block))}
  }))
  return loader.parseAsync(JSON.stringify(descriptor), '')
}

// --- D+A skin stats: dominant counts and totals per joint -------------------
function skinStats(asset) {
  let mesh = null, best = -1
  asset.scene.traverse(o => {
    if (o.isSkinnedMesh && o.geometry.attributes.skinIndex
      && o.geometry.attributes.skinIndex.count > best) {mesh = o; best = o.geometry.attributes.skinIndex.count}
  })
  if (!mesh) throw Error('no SkinnedMesh in pack')
  const order = mesh.skeleton.bones.map(b => b.name)
  const si = mesh.geometry.attributes.skinIndex
  const sw = mesh.geometry.attributes.skinWeight
  const n = si.count
  const dom = new Array(order.length).fill(0)
  const tot = new Array(order.length).fill(0)
  let single = 0
  for (let i = 0; i < n; i++) {
    let best = -1, bw = -1, nonzero = 0
    for (let k = 0; k < 4; k++) {
      const w = sw.array[i * 4 + k], jnt = si.array[i * 4 + k]
      if (w > 1e-4) nonzero++
      if (w > bw) {bw = w; best = jnt}
    }
    if (nonzero <= 1) single++
    dom[best]++; tot[best] += bw
  }
  return {mesh, order, dom, tot, verts: n, single}
}

// --- C weight-blend band per bend pair --------------------------------------
const PAIRS = [
  ['shoulder_l', 'upperarm_l', 'shoulder'], ['upperarm_l', 'lowerarm_l', 'elbow'],
  ['lowerarm_l', 'hand_l', 'wrist'], ['hip', 'upperleg_l', 'hipjoint'],
  ['upperleg_l', 'lowerleg_l', 'knee'], ['lowerleg_l', 'foot_l', 'ankle'],
  ['spine_01', 'spine_02', 'waist-low'], ['spine_02', 'spine_03', 'waist-high'],
  ['shoulder_r', 'upperarm_r', 'shoulder'], ['upperarm_r', 'lowerarm_r', 'elbow'],
  ['lowerarm_r', 'hand_r', 'wrist'], ['hip', 'upperleg_r', 'hipjoint'],
  ['upperleg_r', 'lowerleg_r', 'knee'], ['lowerleg_r', 'foot_r', 'ankle'],
]
function bandStats(asset, stats) {
  const bones = stats.mesh.skeleton.bones
  const idx = name => stats.order.indexOf(name)
  const sw = stats.mesh.geometry.attributes.skinWeight
  stats.mesh.updateMatrixWorld(true)
  const world = new Map()
  for (const [a] of PAIRS) {
    if (!world.has(a)) world.set(a, bones[idx(a)].getWorldPosition(new Vector3()))
  }
  const pos = stats.mesh.geometry.attributes.position
  const out = []
  for (const [a, b, label] of PAIRS) {
    const ia = idx(a), ib = idx(b)
    if (ia < 0 || ib < 0) continue
    const pa = world.get(a), pb = bones[idx(b)].getWorldPosition(new Vector3())
    const axis = pb.clone().sub(pa), len = axis.length()
    if (len < 1e-6) continue
    axis.normalize()
    const ts = []
    const v = new Vector3()
    for (let i = 0; i < stats.verts; i++) {
      let wa = 0, wb = 0
      for (let k = 0; k < 4; k++) {
        const jnt = si(i, k), w = sw.array[i * 4 + k]
        if (jnt === ia) wa += w
        if (jnt === ib) wb += w
      }
      if (wa >= .1 && wb >= .1) {
        v.fromBufferAttribute(pos, i).applyMatrix4(stats.mesh.matrixWorld)
        ts.push(v.clone().sub(pa).dot(axis))
      }
    }
    ts.sort((x, y) => x - y)
    const p = q => ts.length ? ts[Math.min(ts.length - 1, Math.floor(q * ts.length))] : 0
    out.push({pair: `${a}|${b}`, label, mix: ts.length,
      band: ts.length > 4 ? (p(.9) - p(.1)) / len : null})
  }
  return out
  function si(i, k) {return stats.mesh.geometry.attributes.skinIndex.array[i * 4 + k]}
}

// --- replay one state on a fresh pack rig ------------------------------------
function restChain(bones, bind) {
  const P = name => {
    const i = bones.findIndex(b => b.name === name)
    const v = new Vector3(), q = new Quaternion(), s = new Vector3()
    bind[i].decompose(v, q, s)
    return v
  }
  const leg = side => P('hip').distanceTo(P('upperleg_' + side))
    + P('upperleg_' + side).distanceTo(P('lowerleg_' + side))
    + P('lowerleg_' + side).distanceTo(P('foot_' + side))
  const arm = side => P('shoulder_' + side).distanceTo(P('upperarm_' + side))
    + P('upperarm_' + side).distanceTo(P('lowerarm_' + side))
    + P('lowerarm_' + side).distanceTo(P('hand_' + side))
  const rest = side => P('hip').distanceTo(P('foot_' + side))
  return {leg, arm, rest}
}

function makeRig(asset) {
  let mesh = null, best = -1
  asset.scene.traverse(o => {
    if (o.isSkinnedMesh && o.geometry.attributes.skinIndex
      && o.geometry.attributes.skinIndex.count > best) {mesh = o; best = o.geometry.attributes.skinIndex.count}
  })
  const root = new Group(); root.add(asset.scene); root.updateMatrixWorld(true)
  // The shipped load-time table (spider/index.js makeSpiderPlayer — kept in
  // sync): skeleton bones, IBM-inverted bind normalized by the PR #6 re-aim
  // (the skin's inverses rebuilt with it), then the pack's own pelvis
  // height and hip-band bulk. A probe on the raw bind would replay poses
  // the runtime never ships.
  const bones = mesh.skeleton.bones
  const bind = mesh.skeleton.boneInverses.map(m => m.clone().invert())
  normalizeBind(bones, bind, mesh.skeleton.boneInverses)
  const bindY = name => {
    const i = bones.findIndex(b => b.name === name)
    if (i < 0) return null
    const p = new Vector3(), q = new Quaternion(), s = new Vector3()
    bind[i].decompose(p, q, s)
    return Number.isFinite(p.y) ? p.y : null
  }
  const hipY = bindY('hip')
  const ground = Math.min(...['foot_l', 'foot_r', 'ball_l', 'ball_r']
    .map(bindY).filter(v => v !== null))
  const pelvisY = hipY !== null && Number.isFinite(ground) ? hipY - ground : undefined
  // verbatim from spider/index.js's bulk measure (keep in sync)
  const bulk = (() => {
    try {
      const idx = bones.findIndex(b => b.name === 'hip')
      const pa = mesh.geometry.attributes.position
      const si = mesh.geometry.attributes.skinIndex
      const sw = mesh.geometry.attributes.skinWeight
      if (idx < 0 || !pa || !si || !sw) return undefined
      root.updateMatrixWorld(true)
      const hipWorld = new Vector3()
      bones[idx].getWorldPosition(hipWorld)
      const eff = new (bind[0].constructor)().multiplyMatrices(bones[idx].matrixWorld,
        mesh.skeleton.boneInverses[idx])
      const p = new Vector3(), q = new Quaternion(), s = new Vector3()
      eff.decompose(p, q, s)
      const k = s.x
      if (!(k > .3 && k < 3) || Math.abs(s.y - k) > 1e-3 || Math.abs(s.z - k) > 1e-3) return undefined
      const N = {Int8Array: 127, Int16Array: 32767, Uint8Array: 255, Uint16Array: 65535}
      const nrm = pa.normalized ? (N[pa.array.constructor.name] ?? 1) : 1
      const wsr = sw.array.constructor === Uint8Array ? 255
        : sw.array.constructor === Uint16Array ? 65535 : 1
      const TORSO = /^(hip|spine|pelvis|root)/
      const xs = []
      for (let i = 0; i < pa.count; i++) {
        const y = k * pa.array[i * 3 + 1] / nrm + p.y
        if (y < hipWorld.y - .05 || y > hipWorld.y + .10) continue
        let best = -1, bw = 0
        for (let j = 0; j < 4; j++) {
          const w = sw.array[i * 4 + j] / wsr
          if (w > bw) {bw = w; best = si.array[i * 4 + j]}
        }
        if (!TORSO.test(bones[best]?.name ?? '')) continue
        xs.push(Math.abs(k * pa.array[i * 3] / nrm + p.x))
      }
      if (xs.length < 20) return undefined
      xs.sort((a, b) => a - b)
      const half = xs[Math.min(xs.length - 1, Math.floor(.9 * xs.length))]
      return half > .08 && half < .4 ? half : undefined
    } catch {return undefined}
  })()
  const table = {bones, bind, pelvisY, bulk}
  const u = v => ({value: v})
  const uniforms = {time: u(0), look: u(new Vector4()), motion: u(new Vector4()),
    recognition: u(new Vector3()), curlLag: u(new Vector3()), damp: u(new Vector2(-1e4, 0))}
  const animate = movement({table, root, uniforms,
    feet: [new Vector3(), new Vector3()], eyes: new Vector3()})
  const byName = new Map(bones.map(b => [b.name, b]))
  return {table, root, animate, bones, byName}
}

async function replay(path, kind) {
  const asset = await loadPack(path)
  const rig = makeRig(asset)
  const {table, root, animate, bones, byName} = rig
  const direct = director()
  const chain = restChain(bones, table.bind)
  const one = state()
  const at = new Vector3()
  let t = 0, first = true
  const prev = new Map()
  const omega = new Map()
  const reach = {legL: [], legR: [], armL: [], armR: []}
  const bump = (map, k, v) => (map.get(k) ?? map.set(k, []).get(k)).push(v)
  let groove = null

  const record = () => {
    root.updateMatrixWorld(true)
    for (const b of bones) {
      const p = prev.get(b.name)
      if (p) {
        const ang = 2 * Math.acos(Math.min(1, Math.abs(b.quaternion.dot(p))))
        bump(omega, b.name, ang / DT)
      }
      prev.set(b.name, b.quaternion.clone())
    }
    const W = n => byName.get(n).getWorldPosition(new Vector3())
    reach.legL.push(W('hip').distanceTo(W('foot_l')) / chain.leg('l'))
    reach.legR.push(W('hip').distanceTo(W('foot_r')) / chain.leg('r'))
    reach.armL.push(W('shoulder_l').distanceTo(W('hand_l')) / chain.arm('l'))
    reach.armR.push(W('shoulder_r').distanceTo(W('hand_r')) / chain.arm('r'))
  }
  const drive = (fields, speed) => {
    t += DT; Object.assign(one, fields, {age: t})
    at.x += one.velocity.x * DT; at.z += one.velocity.z * DT
    root.position.set(at.x, at.y, at.z)
    animate(t, DT, speed, first, direct(one, DT, first)); first = false
    record()
  }

  if (kind === 'idle') for (let i = 0; i < FRAMES; i++) drive(state({mode: 'ground', velocity: V(0, 0, 0), clearance: 0}), 0)
  else if (kind === 'walk') for (let i = 0; i < FRAMES; i++) drive(state({mode: 'ground', velocity: V(0, 0, -1.7), clearance: 0}), 1.7)
  else if (kind === 'run') for (let i = 0; i < FRAMES; i++) drive(state({mode: 'ground', velocity: V(0, 0, -9), clearance: 0}), 9)
  else if (kind === 'fall') for (let i = 0; i < FRAMES; i++) drive(state({mode: 'air', velocity: V(0, -9, 14)}), 16)
  else if (kind === 'dance') {
    for (let i = 0; i < 40; i++) drive(state({mode: 'ground', velocity: V(0, 0, 0), clearance: 0}), 0)
    groove = dance(table.rig); groove.play('bow')
    for (let k = 0; k < FRAMES; k++) {
      t += DT
      groove(DT, true, 0, false)
      record()
    }
  }
  const rms = {}
  for (const [k, vs] of omega) {
    rms[k] = Math.sqrt(vs.reduce((s, x) => s + x * x, 0) / vs.length)
  }
  return {rms, reach, chainLeg: chain.leg('l'), chainArm: chain.arm('l'),
    restLeg: chain.rest('l') / chain.leg('l'), pelvisY: table.pelvisY, bulk: table.bulk}
}

// --- reach stats -------------------------------------------------------------
function reachStats(rows) {
  const s = [...rows].sort((a, b) => a - b)
  const p = q => s[Math.min(s.length - 1, Math.floor(q * s.length))]
  return {mean: rows.reduce((a, b) => a + b, 0) / rows.length,
    p95: p(.95), locked: rows.filter(x => x >= .98).length / rows.length,
    folded: rows.filter(x => x <= .6).length / rows.length}
}

// --- per pack ----------------------------------------------------------------
const report = {}
for (const path of packs) {
  const id = path.split('/').pop().replace(/\.bin$/, '')
  process.stderr.write(`[${id}] loading…\n`)
  const first = await loadPack(path)
  const skin = skinStats(first)
  const bands = bandStats(first, skin)
  const states = {}
  for (const kind of ['idle', 'walk', 'run', 'fall', 'dance']) {
    states[kind] = await replay(path, kind)
  }
  // the matrix: max RMS across states against dominant weight
  const joints = skin.order.map((name, i) => ({
    name, dom: skin.dom[i], share: skin.dom[i] / skin.verts,
    rms: Math.max(...['idle', 'walk', 'run', 'fall', 'dance'].map(k => states[k].rms[name] ?? 0)),
  }))
  const drivenWeightless = joints.filter(j => j.rms > .05 && j.dom === 0)
    .sort((a, b) => b.rms - a.rms)
  const weightedStill = joints.filter(j => j.dom > 20 && j.rms < .01)
    .sort((a, b) => b.dom - a.dom)
  const topDriven = [...joints].sort((a, b) => b.rms - a.rms).slice(0, 14)
  report[id] = {
    density: {verts: skin.verts, weightedJoints: skin.dom.filter(d => d > 0).length,
      singleInfluence: skin.single / skin.verts},
    pelvisY: states.idle.pelvisY, bulk: states.idle.bulk,
    restLegReach: states.idle.restLeg,
    reach: Object.fromEntries(['idle', 'walk', 'run', 'fall', 'dance'].map(k => [k,
      {legL: reachStats(states[k].reach.legL), legR: reachStats(states[k].reach.legR),
       armL: reachStats(states[k].reach.armL), armR: reachStats(states[k].reach.armR)}])),
    bands, drivenWeightless, weightedStill, topDriven,
  }
}

// --- print --------------------------------------------------------------------
for (const [id, r] of Object.entries(report)) {
  console.log(`\n=== ${id} ===  verts ${r.density.verts}  weightedJoints ${r.density.weightedJoints}/88  singleInfluence ${(r.density.singleInfluence * 100).toFixed(1)}%  pelvisY ${r.pelvisY}  bulk ${r.bulk}  restLegReach ${r.restLegReach?.toFixed(3)}`)
  console.log('  driven-but-weightless (rms>.05 rad/s, dom=0):')
  for (const j of r.drivenWeightless.slice(0, 8)) console.log(`    ${j.name.padEnd(20)} rms ${j.rms.toFixed(3)}`)
  if (!r.drivenWeightless.length) console.log('    (none)')
  console.log('  weighted-but-still (dom>20, rms<.01):')
  for (const j of r.weightedStill.slice(0, 8)) console.log(`    ${j.name.padEnd(20)} dom ${j.dom} (${(j.share * 100).toFixed(1)}%)`)
  if (!r.weightedStill.length) console.log('    (none)')
  console.log('  top driven joints:')
  for (const j of r.topDriven) console.log(`    ${j.name.padEnd(20)} rms ${j.rms.toFixed(3)}  dom ${j.dom} (${(j.share * 100).toFixed(1)}%)`)
  console.log('  reach (legL: mean/p95/locked≥.98/folded≤.6):')
  for (const [k, v] of Object.entries(r.reach)) {
    const f = x => `${x.mean.toFixed(2)}/${x.p95.toFixed(2)}/${(x.locked * 100).toFixed(0)}%/${(x.folded * 100).toFixed(0)}%`
    console.log(`    ${k.padEnd(6)} legL ${f(v.legL)}  legR ${f(v.legR)}  armL ${f(v.armL)}  armR ${f(v.armR)}`)
  }
  console.log('  weight-blend bands (mix verts, axial spread ÷ bone length):')
  for (const b of r.bands) console.log(`    ${b.label.padEnd(11)} ${b.pair.padEnd(24)} mix ${String(b.mix).padStart(4)}  band ${b.band == null ? '—' : b.band.toFixed(3)}`)
}
if (jsonPath) {writeFileSync(jsonPath, JSON.stringify(report, null, 1)); console.log(`\njson → ${jsonPath}`)}
