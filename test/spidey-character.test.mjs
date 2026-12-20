// Tests for the skinned character loader and its pose driver (character.js) —
// the decompiled muscle-clip bake is shelved (its limb rotations land ~180
// degrees off the rest frame; see the header there), so the driver poses the
// rig directly: each state aims bones at world directions and the quats
// slerp toward them. The loader is exercised through injected fetch/loader
// doubles, so the real GLB is never needed here (it is owner-local); the
// driver runs on a real three Bone hierarchy with real rest transforms.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Group, Bone, Vector3, Quaternion } from 'three'
import { createCharacter, CHARACTER_PATHS } from '../src/game/motion/spidey/character.js'
import { createSpideyMode } from '../src/game/motion/spidey/mode.js'

// A bone chain: parent -> child, child offset along +Y (the rig's own
// convention), so every bone's rest direction is its own +Y in world.
function chain(parent, name, offset = 0.25) {
  const b = new Bone()
  b.name = name
  b.position.set(0, offset, 0)
  parent.add(b)
  return b
}

// A GLB double with the arms of the rig the driver aims at. No skin — the
// pose driver only moves bones.
function fakeGltf({ withBones = true } = {}) {
  const scene = new Group()
  if (withBones) {
    const hips = new Bone()
    hips.name = 'mixamorigHips'
    hips.position.set(0, 1, 0)
    scene.add(hips)
    const spine = chain(hips, 'mixamorigSpine')
    const lSho = chain(spine, 'mixamorigLeftShoulder')
    const lArm = chain(lSho, 'mixamorigLeftArm')
    chain(lArm, 'mixamorigLeftForeArm')
    const rSho = chain(spine, 'mixamorigRightShoulder')
    const rArm = chain(rSho, 'mixamorigRightArm')
    chain(rArm, 'mixamorigRightForeArm')
    const lUp = chain(hips, 'mixamorigLeftUpLeg')
    chain(lUp, 'mixamorigLeftLeg')
    const rUp = chain(hips, 'mixamorigRightUpLeg')
    chain(rUp, 'mixamorigRightLeg')
    // the T-pose: arms out along x — rotate the shoulder chains so the arms
    // point sideways, like the real rig's rest
    lSho.rotation.z = Math.PI / 2
    rSho.rotation.z = -Math.PI / 2
  }
  return { scene, animations: [] }
}

function loaderFor(gltf, log = null) {
  return () => ({ parseAsync: async () => (log?.push('parsed'), gltf) })
}

function okFetch(body = new ArrayBuffer(8)) {
  return async () => ({ ok: true, arrayBuffer: async () => body })
}

test('paths point at the gitignored drop point, anim GLB first', () => {
  assert.deepEqual(CHARACTER_PATHS, [
    'out/spidey/spider-fuser-anim.glb',
    'out/spidey/spider-fuser.glb',
  ])
})

test('no GLB on disk: the loader reports proxy and adds nothing visible', async () => {
  const scene = new Group()
  const notFound = async () => ({ ok: false, status: 404 })
  const ch = createCharacter({ scene, fetchImpl: notFound })
  const source = await ch.ready
  assert.equal(source, 'proxy')
  assert.equal(ch.source, 'proxy')
  assert.equal(ch.root.visible, false)
  assert.equal(scene.children.length, 1) // the (invisible) root is in the scene
  assert.equal(Object.keys(ch.actions).length, 0)
  // a proxy drive and follow are safe no-ops
  ch.drive({ attached: true, style: 'Swing1' })
  ch.update(0.016)
  ch.follow({ x: 1, y: 2, z: 3 })
  assert.equal(ch.root.position.x, 0)
})

test('the anim GLB loads: root visible, the rig measured, no mixer', async () => {
  const scene = new Group()
  const gltf = fakeGltf()
  const ch = createCharacter({ scene, fetchImpl: okFetch(), makeLoader: loaderFor(gltf) })
  const source = await ch.ready
  assert.equal(source, 'glb')
  assert.equal(ch.source, 'glb')
  assert.equal(ch.root.visible, true)
  // the decompiled clips are unplayed: the driver is procedural, so the
  // action table stays empty and no mixer is built
  assert.equal(Object.keys(ch.actions).length, 0)
  assert.equal(ch.mixer, null)
})

test('the rig-only GLB is the second path when the anim GLB is absent', async () => {
  let asked = 0
  const fetchImpl = async url => {
    asked++
    return { ok: !url.includes('anim'), status: url.includes('anim') ? 404 : 200,
      arrayBuffer: async () => new ArrayBuffer(8) }
  }
  const ch = createCharacter({ fetchImpl, makeLoader: loaderFor(fakeGltf()) })
  const source = await ch.ready
  assert.equal(source, 'glb')
  assert.equal(asked, 2, 'the anim path must be tried before the rig path')
})

test('the driver aims the arms up while the web holds the root', async () => {
  const ch = createCharacter({ fetchImpl: okFetch(), makeLoader: loaderFor(fakeGltf()) })
  await ch.ready
  const arm = ch.root.getObjectByName('mixamorigLeftArm')
  const restQ = arm.quaternion.clone()
  ch.drive({ attached: true, style: 'Swing3' })
  for (let i = 0; i < 6; i++) ch.update(1) // ease fully onto the swing target
  const turned = restQ.angleTo(arm.quaternion)
  assert.ok(turned > 0.5, 'the swing pose did not lift the arms from rest: ' + turned)
  // the aim is world-direction driven, so a different style name cannot
  // change the swing pose — the state machine picked it, not the clip table
  // (the eased slerp still converges toward the same target, so allow the
  // leftover easing distance, not just exact equality)
  const swung = arm.quaternion.clone()
  ch.drive({ attached: true, style: 'Swing9' })
  for (let i = 0; i < 6; i++) ch.update(1) // ease fully onto the target
  assert.ok(swung.angleTo(arm.quaternion) < 0.02, 'the style name moved the pose')
})

test('release eases the arms forward and the fall follows through', async () => {
  const ch = createCharacter({ fetchImpl: okFetch(), makeLoader: loaderFor(fakeGltf()) })
  await ch.ready
  const arm = ch.root.getObjectByName('mixamorigLeftArm')
  const restQ = arm.quaternion.clone()
  ch.drive({ attached: true, style: 'Swing1' })
  for (let i = 0; i < 6; i++) ch.update(1)
  const swung = arm.quaternion.clone()
  // the mode hands the release: the end pose reaches forward, not up
  ch.drive({ attached: false, end: 'SwingEnd5', action: 'air' })
  for (let i = 0; i < 6; i++) ch.update(1)
  const reached = arm.quaternion.clone()
  assert.ok(reached.angleTo(swung) > 0.2, 'the release did not change the pose')
  // the follow-through fall then spreads the body — a pose transition, not
  // a held clip: the air state takes the body over from the release reach
  ch.drive({ attached: false, action: 'air' })
  for (let i = 0; i < 6; i++) ch.update(1)
  const spread = arm.quaternion.clone()
  assert.ok(spread.angleTo(reached) > 0.05, 'the fall did not follow through from the reach')
  assert.ok(restQ.angleTo(spread) > 0.3, 'the fall pose collapsed back to rest')
})

test('grounded states mirror the shared motor: idle slow, run fast, crouch on landing', async () => {
  const ch = createCharacter({ fetchImpl: okFetch(), makeLoader: loaderFor(fakeGltf()) })
  await ch.ready
  const arm = ch.root.getObjectByName('mixamorigLeftArm')
  ch.drive({ attached: false, action: 'ground', speed: 1 })
  ch.update(1)
  const idleQ = arm.quaternion.clone()
  ch.drive({ attached: false, action: 'ground', speed: 9 })
  ch.update(1)
  const runQ = arm.quaternion.clone()
  assert.ok(idleQ.angleTo(runQ) > 0.05, 'the run pose did not swing the arms')
  ch.drive({ attached: false, action: 'land' })
  ch.update(1)
  const landQ = arm.quaternion.clone()
  assert.ok(landQ.angleTo(runQ) > 0.05, 'the landing did not change the pose')
  // easing, not snapping: a single small step moves part of the way
  ch.drive({ attached: false, action: 'ground', speed: 1 })
  const from = arm.quaternion.clone()
  ch.update(0.05)
  const k = from.angleTo(arm.quaternion) / Math.max(1e-9, from.angleTo(idleQ))
  assert.ok(k > 0 && k < 0.9, 'the pose eased by ' + k + ' of the way in one small step')
})

test('a rig without the expected bones is a safe no-op, and states still cycle', async () => {
  // a GLB with no mixamorig bones at all: the driver must not throw and the
  // mode's sync path stays intact
  const ch = createCharacter({ fetchImpl: okFetch(), makeLoader: loaderFor(fakeGltf({ withBones: false })) })
  await ch.ready
  assert.equal(ch.source, 'glb')
  ch.drive({ attached: true, style: 'Swing1' })
  ch.update(0.016)
  ch.drive({ attached: false, action: 'air', vy: -3 })
  ch.update(0.016)
  ch.drive({ attached: false, action: 'ground', speed: 9 })
  ch.update(0.016)
  // the pose table never grew (nothing to aim at)
  assert.equal(ch.root.children.length, 1)
})

test('follow rides the root: position always, yaw while the web does not hold', async () => {
  const ch = createCharacter({ fetchImpl: okFetch(), makeLoader: loaderFor(fakeGltf()) })
  await ch.ready
  ch.follow({ x: 5, y: 40, z: -7 }, 1.23)
  assert.equal(ch.root.position.x, 5)
  assert.equal(ch.root.position.z, -7)
  assert.ok(Math.abs(ch.root.rotation.y - 1.23) < 1e-12)
  // a null yaw (the web holds the root) leaves the facing alone
  ch.follow({ x: 6, y: 40, z: -8 }, null)
  assert.ok(Math.abs(ch.root.rotation.y - 1.23) < 1e-12)
})
test('the mode drives the character through attach, swing, release', async () => {
  // the mode gets the failing fetch: proxy — but syncCharacter still runs
  const player = { position: { x: 0, y: 40, z: 0 } }
  const mode = createSpideyMode({ player, fetchImpl: async () => ({ ok: false, status: 404 }) })
  const source = await mode.character.ready
  assert.equal(source, 'proxy')
  // the attach/swing cycle runs the same sync path without a GLB
  mode.fixedStep(0.02, { time: 1, webPoint: { x: 10, y: 55, z: 0 } })
  assert.equal(mode.attached, true)
  const r = mode.fixedStep(0.02, { time: 3, forceRelease: true })
  assert.equal(r.event, 'release')
  assert.ok(mode.character.root.position.x === 0) // proxy follow: a no-op
})
