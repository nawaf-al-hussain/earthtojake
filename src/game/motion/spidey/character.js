// character.js — the SpiderFuser character: the owner-local skinned GLB,
// loaded when it is present, driven by a procedural pose layer. IP posture
// (PLAN.md): no SpiderFuser art is committed — the GLB lives at the
// gitignored drop point below and is fetched at runtime; the loader reports
// 'proxy' honestly when it is absent, and the mode runs on the shared actor
// as before.
//
// Why poses and not the baked clips: the decompiled Unity muscle clips were
// converted to a 338-clip GLB (tools/spidey/bake_clips_glb.py), but the
// muscle->bone math is closed-source Unity internals and the conversion's
// approximations land the limbs ~180 degrees off the rest frame — playing
// any baked clip flings the skeleton into shards (measured 2026-12-20:
// RightUpLeg 178.2 degrees, LeftForeArm 159.1, Hips 150.7 off rest at Idle
// frame 0; no quaternion convention change recovers it). The GLB's skin
// itself is sound once its inverseBindMatrices match the exported node tree
// (tools/spidey/fix_fuser_binds.py rewrites them; rest pose and arbitrary
// posed bones render and measure clean). So the driver poses the rig
// directly: each state aims a handful of bones at world directions in the
// character's own frame and the quats slerp toward them — correct by
// construction, and the swing reads as the body hanging off its web line.
//
// The GLBs come from tools/spidey/export_fuser_glb.py (rig) and
// bake_clips_glb.py (clips, currently unplayed). The anim GLB is still the
// primary fetch (it carries the same mesh), the rig-only GLB the fallback.

import { Box3, Group, Quaternion, Sphere, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { spiderSkin } from '../../../player/spider/index.js'
import { depth } from '../../../player/layers.js'
import { figureShadows } from '../../../player/shade.js'

// Where the owner drops the locally exported character (never committed;
// out/ is generated-only territory per AGENTS.md). mode.js re-exports this
// for its own docs/tests.
export const CHARACTER_PATHS = [
  'out/spidey/spider-fuser-anim.glb',
  'out/spidey/spider-fuser.glb',
]

// How fast the posed bones ease toward their targets (1/s). The game's own
// figures read at similar rates; the slerp weight is rate * dt clamped.
const POSE_RATE = 8

// The aim targets per state, in the character's frame (x right, y up,
// z toward the character's back; the root's quaternion carries the facing).
// Each entry aims a bone so its rest direction turns onto the target.
const V = (x, y, z) => new Vector3(x, y, z).normalize()
const AIM = {
  swing: {
    LeftArm: V(0.3, 1, 0), RightArm: V(-0.3, 1, 0),
    LeftForeArm: V(0.12, 1, 0), RightForeArm: V(-0.12, 1, 0),
    LeftUpLeg: V(0.1, -1, 0.12), RightUpLeg: V(-0.25, -1, 0),
    LeftLeg: V(0.1, -0.9, -0.25), RightLeg: V(-0.1, -0.95, -0.1),
    Spine: V(0, 1, 0.12),
  },
  air: {
    LeftArm: V(0.8, 0.45, 0), RightArm: V(-0.8, 0.45, 0),
    LeftForeArm: V(0.9, 0.3, 0), RightForeArm: V(-0.9, 0.3, 0),
    LeftUpLeg: V(0.3, -0.9, 0.1), RightUpLeg: V(-0.45, -0.8, -0.05),
    LeftLeg: V(0.3, -0.8, -0.3), RightLeg: V(-0.45, -0.8, -0.2),
  },
  idle: {
    LeftArm: V(0.55, -0.75, 0), RightArm: V(-0.55, -0.75, 0),
    LeftForeArm: V(0.5, -0.8, 0.15), RightForeArm: V(-0.5, -0.8, 0.15),
  },
  run: {
    LeftArm: V(0.6, -0.6, 0.35), RightArm: V(-0.6, -0.6, -0.35),
    LeftForeArm: V(0.55, -0.7, 0.4), RightForeArm: V(-0.55, -0.7, -0.4),
    LeftUpLeg: V(0.15, -0.95, 0.4), RightUpLeg: V(-0.15, -0.95, -0.4),
    LeftLeg: V(0.1, -0.9, -0.3), RightLeg: V(-0.1, -0.9, -0.3),
  },
  land: {
    LeftArm: V(0.7, -0.5, 0.3), RightArm: V(-0.7, -0.5, 0.3),
    LeftUpLeg: V(0.55, -0.55, 0.15), RightUpLeg: V(-0.55, -0.55, 0.15),
    LeftLeg: V(0.35, -0.75, -0.5), RightLeg: V(-0.35, -0.75, -0.5),
    Spine: V(0, 0.45, 0.7),
  },
  end: {
    LeftArm: V(0.65, 0.25, 0.8), RightArm: V(-0.65, 0.25, 0.8),
    LeftForeArm: V(0.7, 0.2, 0.85), RightForeArm: V(-0.7, 0.2, 0.85),
    LeftUpLeg: V(0.2, -0.95, 0), RightUpLeg: V(-0.35, -0.85, -0.1),
  },
}
// The run cycle swaps the limb aims by phase; the swing of each limb around
// the idle stance. `phase` is the run cycle's own time (speed-accumulated).
function runPose(phase) {
  const s = Math.sin(phase * 9)
  const c = Math.cos(phase * 9)
  return {
    LeftArm: V(0.55 - 0.25 * s, -0.75, 0.3 * s),
    RightArm: V(-0.55 + 0.25 * s, -0.75, -0.3 * s),
    LeftForeArm: V(0.5, -0.8, 0.15 + 0.3 * s),
    RightForeArm: V(-0.5, -0.8, 0.15 - 0.3 * s),
    LeftUpLeg: V(0.1, -0.95, 0.35 * s),
    RightUpLeg: V(-0.1, -0.95, -0.35 * s),
    LeftLeg: V(0.1, -0.9, -0.3 * Math.max(0, -s)),
    RightLeg: V(-0.1, -0.9, -0.3 * Math.max(0, s)),
  }
}

function pickPose(state) {
  if (state.attached) return 'swing'
  if (state.end) return 'end'
  if (state.action === 'land') return 'land'
  if (state.action === 'air') return (state.vy ?? 0) > 1 ? 'air' : 'air'
  if (state.action === 'ground') return (state.speed ?? 0) > 4.5 ? 'run' : 'idle'
  return 'idle'
}

export function createCharacter({ scene = null, fetchImpl = null,
  paths = CHARACTER_PATHS, makeLoader = null, shared = null } = {}) {
  const fetcher = fetchImpl ?? (typeof fetch === 'function' ? fetch : null)
  const root = new Group()
  root.visible = false
  if (scene) scene.add(root)

  const character = {
    source: 'proxy',
    root,
    mixer: null,
    actions: {},
    ready: null,
    drive() {},
    update() {},
    follow() {},
    face() {}, // the proxy turns nothing: the shared actor keeps its own facing
  }

  // The pose driver's state, closed over and rebound once a GLB lands.
  const rig = {
    bones: new Map(), // name -> Bone
    rest: new Map(), // name -> rest local quaternion
    dir0: new Map(), // name -> the bone's rest direction, in root space
    parentW: new Map(), // name -> the parent's rest world quaternion
    targets: new Map(), // name -> local quaternion it eases toward
    runPhase: 0,
  }
  let lastRootQuat = null
  let lastRootPos = null

  function measureRig() {
    rig.bones.clear(); rig.rest.clear(); rig.dir0.clear()
    rig.parentW.clear(); rig.targets.clear()
    root.traverse(o => {
      if (o.isBone) rig.bones.set(o.name.replace(/^mixamorig:?/, ''), o)
    })
    root.updateMatrixWorld(true)
    for (const b of rig.bones.values()) {
      const name = b.name.replace(/^mixamorig:?/, '')
      rig.rest.set(name, b.quaternion.clone())
      const kids = (b.children || []).filter(c => c.isBone)
      const from = new Vector3(); const to = new Vector3()
      b.getWorldPosition(from)
      if (kids.length) kids[0].getWorldPosition(to)
      else to.copy(from).add(new Vector3(0, 1, 0)
        .applyQuaternion(b.getWorldQuaternion(new Quaternion())))
      rig.dir0.set(name, to.sub(from).normalize())
      rig.parentW.set(name, b.parent
        ? b.parent.getWorldQuaternion(new Quaternion())
        : new Quaternion())
    }
  }

  function aimTarget(name, targetWorld) {
    // the local quaternion that turns the bone's rest direction onto
    // targetWorld (root space), composed with its rest local rotation
    const d0 = rig.dir0.get(name)
    const P = rig.parentW.get(name)
    if (!d0 || !P) return null
    const dq = new Quaternion().setFromUnitVectors(d0, targetWorld)
    const restW = P.clone().multiply(rig.rest.get(name))
    const newW = dq.clone().multiply(restW)
    return P.clone().invert().multiply(newW)
  }

  function driveImpl(state = {}) {
    if (typeof process !== 'undefined' && process.env.SPIDEY_DEBUG) {
      console.log('[pose-debug] driveImpl called, rig.bones.size =', rig.bones.size,
        'keys', [...rig.bones.keys()].slice(0, 12).join(','))
    }
    if (!rig.bones.size) return
    const poseName = pickPose(state)
    const table = poseName === 'run'
      ? runPose(rig.runPhase)
      : AIM[poseName]
    const weight = poseName === 'run' ? 1 : 0.9
    // While attached, the arms aim at the actual web anchor when the mode
    // hands one over — the body hangs off its own line, whatever the arc.
    let anchorDir = null
    if (state.attached && state.anchor && lastRootQuat && lastRootPos) {
      anchorDir = new Vector3().copy(state.anchor).sub(lastRootPos)
      if (anchorDir.lengthSq() > 1e-6) {
        anchorDir.applyQuaternion(lastRootQuat.clone().invert()).normalize()
      } else anchorDir = null
    }
    for (const [name, target] of Object.entries(table)) {
      let aim = target
      if (anchorDir && (name === 'LeftArm' || name === 'RightArm')) {
        aim = anchorDir
      }
      const local = aimTarget(name, aim)
      if (typeof process !== 'undefined' && process.env.SPIDEY_DEBUG) {
        console.log('[pose-debug]', name, 'dir0', rig.dir0.get(name)?.toArray().map(v=>v.toFixed(2)).join(','),
          'local', local ? local.toArray().map(v=>v.toFixed(2)).join(',') : 'NULL')
      }
      if (local) rig.targets.set(name, { local, weight })
    }
    // Bones not in the current table ease back to rest.
    for (const name of [...rig.targets.keys()]) {
      if (!table[name]) {
        const local = rig.rest.get('mixamorig' + name)
        if (local) rig.targets.set(name, { local, weight: 0.9 })
      }
    }
  }

  function updateImpl(dt = 0) {
    if (!rig.bones.size) return
    const k = Math.max(0, Math.min(1, POSE_RATE * dt))
    for (const [name, { local, weight }] of rig.targets) {
      const b = rig.bones.get(name)
      if (b) b.quaternion.slerp(local, Math.min(1, k * weight))
    }
  }

  async function load() {
    for (const path of paths) {
      try {
        if (!fetcher) throw new Error('spidey: no fetch available')
        const res = await fetcher(path)
        if (!res.ok) throw new Error('spidey: ' + path + ' -> ' + res.status)
        const buf = await res.arrayBuffer()
        const loader = makeLoader ? makeLoader() : new GLTFLoader()
        const gltf = await loader.parseAsync(buf, '')
        root.add(gltf.scene)
        // The game's scene carries no three.js lights — every surface is
        // painted by the game's own shaders. The GLB's stock PBR material
        // reads black there (measured 2027-01-02: the live front door drew
        // the skinned body as a solid silhouette once the shared actor
        // stood down). Paint the body with the suit's own shader
        // (player/spider/index.js): the same palette, the same sun/night
        // the city sees, via the stage's shared uniforms.
        root.traverse(o => {
          if (!(o.isMesh || o.isSkinnedMesh)) return
          const map = Array.isArray(o.material)
            ? o.material.find(m => m?.map)?.map : o.material?.map
          o.material = spiderSkin(shared ?? {}, map)
          o.name = o.name || 'SpiderFuser body'
          o.frustumCulled = false
          o.castShadow = true
          o.customDepthMaterial = depth(shared ?? {})
          figureShadows.add(o)
          // SkinnedMesh.computeBoundingSphere walks the bones on the CPU
          // (r180) and one of this pack's joint slots reads undefined there;
          // the pose driver owns the body's extents anyway, so hand the
          // renderer a fixed ball around the standing figure and skip it.
          o.boundingSphere = new Sphere(new Vector3(0, .9, 0), 2.2)
          o.boundingBox = new Box3(new Vector3(-1, 0, -1), new Vector3(1, 1.9, 1))
        })
        root.traverse(o => {
          if (o.isBone) rig.bones.set(o.name.replace(/^mixamorig:?/, ''), o)
        })
        measureRig()
        character.source = 'glb'
        root.visible = true
        character.drive = driveImpl
        character.update = updateImpl
        character.follow = (position, yaw = null, quaternion = null) => {
          root.position.copy(position)
          if (quaternion) root.quaternion.copy(quaternion)
          else if (yaw != null && Number.isFinite(yaw)) root.rotation.y = yaw
          lastRootPos = root.position.clone()
          lastRootQuat = root.quaternion.clone()
        }
        // The swing facing: slerp the root toward the arc's target at the
        // weight the mode computes (moveBlend * 7 * dt, UpdateSwing). three
        // keeps rotation and quaternion in sync, so the yaw mirror above and
        // this slerp hand the same field over cleanly.
        character.face = (targetQuat, weight) => {
          root.quaternion.slerp(targetQuat, Math.max(0, Math.min(1, weight)))
          lastRootQuat = root.quaternion.clone()
        }
        return 'glb'
      } catch {
        // next path; a 404 on the drop point is the honest proxy outcome
      }
    }
    return 'proxy'
  }

  character.ready = load()
  // The proxy keeps whatever follow the mode needs on the root itself: the
  // mode's own position/quaternion path drives the shared actor, so the
  // proxy follow is a no-op by design.
  return character
}

export default { createCharacter, CHARACTER_PATHS }
