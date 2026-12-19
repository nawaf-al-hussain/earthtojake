// Tests for the skinned character loader and its clip driver (character.js) —
// Phase 3b. The loader is exercised through injected fetch/loader doubles, so
// the real GLB is never needed here (it is owner-local); the driver runs on
// real three AnimationClips with real durations.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Group, AnimationClip, LoopOnce, LoopRepeat } from 'three'
import { createCharacter, CHARACTER_PATHS } from '../src/game/motion/spidey/character.js'
import { createSpideyMode } from '../src/game/motion/spidey/mode.js'

// A GLB double: what GLTFLoader.parseAsync resolves to for this project.
function fakeGltf(names, durations = {}) {
  const scene = new Group()
  const inner = new Group()
  inner.name = 'Fuser_RigAvatar'
  scene.add(inner)
  return {
    scene,
    animations: names.map(n =>
      new AnimationClip(n, durations[n] ?? (n === 'Idle' || n === 'Sprint' || n === 'Fall_Front' ? 1 : 1.5), [])),
  }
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

test('the anim GLB loads: root visible, only baked clips get actions', async () => {
  const scene = new Group()
  // Run and Jump never baked (0 frames in the manifest): a GLB that omits
  // them must still load every other clip.
  const gltf = fakeGltf(['Idle', 'Sprint', 'Fall_Start', 'Fall_Front', 'Land',
    'Swing1', 'Swing7', 'SwingEnd1', 'SwingEnd8'])
  const ch = createCharacter({ scene, fetchImpl: okFetch(), makeLoader: loaderFor(gltf) })
  const source = await ch.ready
  assert.equal(source, 'glb')
  assert.equal(ch.source, 'glb')
  assert.equal(ch.root.visible, true)
  for (const n of ['Idle', 'Sprint', 'Fall_Start', 'Fall_Front', 'Land', 'Swing1', 'Swing7', 'SwingEnd1'])
    assert.ok(ch.actions[n], n + ' missing from the actions')
  assert.ok(ch.mixer, 'no mixer over the loaded rig')
})

test('the rig-only GLB is the second path when the anim GLB is absent', async () => {
  let asked = 0
  const fetchImpl = async url => {
    asked++
    return { ok: !url.includes('anim'), status: url.includes('anim') ? 404 : 200,
      arrayBuffer: async () => new ArrayBuffer(8) }
  }
  const ch = createCharacter({ fetchImpl, makeLoader: loaderFor(fakeGltf(['Idle'])) })
  const source = await ch.ready
  assert.equal(source, 'glb')
  assert.equal(asked, 2, 'the anim path must be tried before the rig path')
})

test('the driver plays the picked style clip while the web holds the root', async () => {
  const gltf = fakeGltf(['Idle', 'Sprint', 'Swing3', 'Swing9'])
  const ch = createCharacter({ fetchImpl: okFetch(), makeLoader: loaderFor(gltf) })
  await ch.ready
  ch.drive({ attached: true, style: 'Swing3' })
  const a = ch.actions.Swing3
  assert.ok(a.isRunning(), 'the style clip is not playing')
  assert.equal(a.loop, LoopRepeat, 'a held swing must loop the cycle')
  // a different style crossfades in — the fade, not a hard cut
  ch.drive({ attached: true, style: 'Swing9' })
  assert.ok(ch.actions.Swing9.isRunning())
  ch.update(0.3) // past the crossfade window
  assert.ok(ch.actions.Swing9.getEffectiveWeight() > 0.99, 'the new style did not take the body')
  assert.ok(ch.actions.Swing3.getEffectiveWeight() < 0.01, 'the previous style kept its weight')
})

test('release plays the style SwingEnd once and holds it through the fall', async () => {
  const gltf = fakeGltf(['Idle', 'Sprint', 'Swing1', 'SwingEnd5', 'Fall_Front'])
  const ch = createCharacter({ fetchImpl: okFetch(), makeLoader: loaderFor(gltf) })
  await ch.ready
  ch.drive({ attached: true, style: 'Swing1' })
  ch.update(0.2)
  // the mode hands the release clip's name (from the serialized ends table)
  ch.drive({ attached: false, end: 'SwingEnd5', action: 'air' })
  const end = ch.actions.SwingEnd5
  assert.ok(end.isRunning(), 'the end clip did not start on release')
  assert.equal(end.loop, LoopOnce)
  assert.ok(end.clampWhenFinished)
  // held through the fall: the air fall must not displace a running end
  ch.update(0.2)
  ch.drive({ attached: false, action: 'air' })
  assert.ok(end.isRunning())
  assert.ok(!ch.actions.Fall_Front.isRunning(), 'the fall displaced the end clip')
  // once the end has played out, the fall takes over
  ch.update(1.6)
  ch.drive({ attached: false, action: 'air' })
  assert.ok(ch.actions.Fall_Front.isRunning())
  assert.ok(!end.isRunning())
})

test('grounded states mirror the shared motor: Idle slow, Sprint fast, Land on landing', async () => {
  const gltf = fakeGltf(['Idle', 'Sprint', 'Land'])
  const ch = createCharacter({ fetchImpl: okFetch(), makeLoader: loaderFor(gltf) })
  await ch.ready
  ch.drive({ attached: false, action: 'ground', speed: 1 })
  assert.ok(ch.actions.Idle.isRunning())
  ch.drive({ attached: false, action: 'ground', speed: 9 })
  assert.ok(ch.actions.Sprint.isRunning())
  ch.update(0.3) // past the crossfade window
  assert.ok(ch.actions.Sprint.getEffectiveWeight() > 0.99)
  assert.ok(ch.actions.Idle.getEffectiveWeight() < 0.01, 'Idle kept its weight')
  ch.drive({ attached: false, action: 'land' })
  assert.ok(ch.actions.Land.isRunning())
  assert.equal(ch.actions.Land.loop, LoopOnce)
  // a clamped one-shot asked for again replays, not freezes
  ch.update(1.0) // past Land's 1.5s? no — advance fully below
  ch.update(0.6) // 1.6 total: clamped at the end
  ch.drive({ attached: false, action: 'land' })
  assert.ok(ch.actions.Land.isRunning())
  assert.ok(ch.actions.Land.time < 0.1, 'the replayed Land is clamped at its end')
})

test('missing clips walk the fallback chain (no Run in the bake)', async () => {
  // Sprint exists; Run does not — the fast ground loop lands on Sprint
  const gltf = fakeGltf(['Idle', 'Sprint', 'Air'])
  const ch = createCharacter({ fetchImpl: okFetch(), makeLoader: loaderFor(gltf) })
  await ch.ready
  ch.drive({ attached: false, action: 'ground', speed: 9 })
  assert.ok(ch.actions.Sprint.isRunning())
  // no Fall clips at all: the air request keeps what is running (Air via airRise)
  ch.drive({ attached: false, action: 'air', vy: 2 })
  assert.ok(ch.actions.Air.isRunning())
  ch.drive({ attached: false, action: 'air', vy: -3 }) // Fall_Front missing, Air is the next
  assert.ok(ch.actions.Air.isRunning())
})

test('follow rides the root: position always, yaw while the web does not hold', async () => {
  const gltf = fakeGltf(['Idle'])
  const ch = createCharacter({ fetchImpl: okFetch(), makeLoader: loaderFor(gltf) })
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
