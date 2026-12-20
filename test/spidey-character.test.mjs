// Tests for the skinned character loader and its clip driver (character.js) —
// the decompiled clips are reconstructed now (bake v2): the driver plays the
// SpiderFuser clips through a real three AnimationMixer, one action per
// state. The loader is exercised through injected fetch/loader doubles, so
// the real GLB is never needed here (it is owner-local); the driver runs on
// real mixer actions over named clips.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Group, AnimationClip, QuaternionKeyframeTrack, Vector3 } from 'three'
import { createCharacter, CHARACTER_PATHS, clipFor } from '../src/game/motion/spidey/character.js'
import { createSpideyMode } from '../src/game/motion/spidey/mode.js'

// A minimal clip: one quaternion track on the hips, two keys, so the mixer
// gets a real (if trivial) action with a duration.
function clip(name) {
  const track = new QuaternionKeyframeTrack('.mixamorigHips.quaternion',
    [0, 0.5], [0, 0, 0, 1, 0, 0, 0, 1])
  return new AnimationClip(name, 0.5, [track])
}

const NAMES = ['Idle', 'Walk', 'Sprint', 'Land', 'Jump_Low', 'Fall_Front',
  'AirDown', 'Swing3', 'Swing9', 'SwingEnd5']

function fakeGltf({ withClips = true } = {}) {
  const scene = new Group()
  const hips = new Group()
  hips.name = 'mixamorigHips'
  scene.add(hips)
  return {
    scene,
    animations: withClips ? NAMES.map(clip) : [],
  }
}

function loaderFor(gltf) {
  return () => ({ parseAsync: async () => gltf })
}

function okFetch(body = new ArrayBuffer(8)) {
  return async () => ({ ok: true, arrayBuffer: async () => body })
}

function running(ch) {
  return Object.entries(ch.actions).filter(([, a]) => a.isRunning()).map(([n]) => n)
}

test('paths point at the gitignored drop point, anim GLB first', () => {
  assert.deepEqual(CHARACTER_PATHS, [
    'out/spidey/spider-fuser-anim.glb',
    'out/spidey/spider-fuser.glb',
  ])
})

test('clipFor: the pure state -> clip mapping', () => {
  const has = n => NAMES.includes(n)
  // the web holds the root: the picked style's own swing clip
  assert.equal(clipFor({ attached: true, style: 'Swing3' }, has), 'Swing3')
  assert.equal(clipFor({ attached: true, style: 'Swing9' }, has), 'Swing9')
  // a style without a baked clip falls back to the swing chain
  assert.equal(clipFor({ attached: true, style: 'Swing99' }, has), 'Swing3')
  // the release rides the picked end, one-shot
  assert.equal(clipFor({ attached: false, end: 'SwingEnd5' }, has), 'SwingEnd5')
  // grounded states mirror the motor: sprint fast, walk mid, idle slow
  assert.equal(clipFor({ action: 'ground', speed: 9 }, has), 'Sprint')
  assert.equal(clipFor({ action: 'ground', speed: 3 }, has), 'Walk')
  assert.equal(clipFor({ action: 'ground', speed: 0.2 }, has), 'Idle')
  // air splits by vy: rising jumps, falling falls
  assert.equal(clipFor({ action: 'air', vy: 4 }, has), 'Jump_Low')
  assert.equal(clipFor({ action: 'air', vy: -4 }, has), 'Fall_Front')
  assert.equal(clipFor({ action: 'land' }, has), 'Land')
  // missing names fall through the chain, then to null
  assert.equal(clipFor({ action: 'ground', speed: 9 }, () => false), null)
  assert.equal(clipFor({ action: 'ground', speed: 9 },
    n => NAMES.includes(n) && n !== 'Sprint'), 'CombatRun' in NAMES ? 'CombatRun' : 'Walk')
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

test('the anim GLB loads: root visible, mixer built, one action per clip', async () => {
  const scene = new Group()
  const ch = createCharacter({ scene, fetchImpl: okFetch(),
    makeLoader: loaderFor(fakeGltf()) })
  const source = await ch.ready
  assert.equal(source, 'glb')
  assert.equal(ch.source, 'glb')
  assert.equal(ch.root.visible, true)
  assert.ok(ch.mixer, 'the mixer is built when the GLB carries clips')
  assert.equal(Object.keys(ch.actions).length, NAMES.length)
})

test('the rig-only GLB is the second path when the anim GLB is absent', async () => {
  let asked = 0
  const fetchImpl = async url => {
    asked++
    return { ok: !url.includes('anim'), status: url.includes('anim') ? 404 : 200,
      arrayBuffer: async () => new ArrayBuffer(8) }
  }
  const ch = createCharacter({ fetchImpl, makeLoader: loaderFor(fakeGltf({ withClips: false })) })
  const source = await ch.ready
  assert.equal(source, 'glb')
  assert.equal(asked, 2, 'the anim path must be tried before the rig path')
  assert.equal(ch.mixer, null, 'a GLB without clips stays a pose-less figure')
})

test('the driver plays the picked style swing clip while the web holds the root', async () => {
  const ch = createCharacter({ fetchImpl: okFetch(), makeLoader: loaderFor(fakeGltf()) })
  await ch.ready
  ch.drive({ attached: true, style: 'Swing3' })
  ch.update(0.016)
  assert.deepEqual(running(ch), ['Swing3'])
  // a different style switches to its own clip: the style picks the animation
  ch.drive({ attached: true, style: 'Swing9' })
  ch.update(0.25)
  assert.deepEqual(running(ch), ['Swing9'])
})

test('the release plays the end once, then the fall takes over', async () => {
  const ch = createCharacter({ fetchImpl: okFetch(), makeLoader: loaderFor(fakeGltf()) })
  await ch.ready
  ch.drive({ attached: true, style: 'Swing3' })
  ch.update(0.016)
  ch.drive({ attached: false, end: 'SwingEnd5', action: 'air', vy: -1 })
  ch.update(0.3)
  assert.deepEqual(running(ch), ['SwingEnd5'])
  // the next tick (no end) hands the body to the fall clip
  ch.drive({ attached: false, action: 'air', vy: -4 })
  ch.update(0.3)
  assert.deepEqual(running(ch), ['Fall_Front'])
})

test('grounded states mirror the shared motor through the mixer', async () => {
  const ch = createCharacter({ fetchImpl: okFetch(), makeLoader: loaderFor(fakeGltf()) })
  await ch.ready
  ch.drive({ attached: false, action: 'ground', speed: 9 })
  ch.update(0.016)
  assert.deepEqual(running(ch), ['Sprint'])
  ch.drive({ attached: false, action: 'ground', speed: 3 })
  ch.update(0.3)
  assert.deepEqual(running(ch), ['Walk'])
  ch.drive({ attached: false, action: 'land' })
  ch.update(0.3)
  assert.deepEqual(running(ch), ['Land'])
  ch.drive({ attached: false, action: 'ground', speed: 0.2 })
  ch.update(0.3)
  assert.deepEqual(running(ch), ['Idle'])
})

test('a rig without clips is a safe no-op, and states still cycle', async () => {
  const ch = createCharacter({ fetchImpl: okFetch(),
    makeLoader: loaderFor(fakeGltf({ withClips: false })) })
  await ch.ready
  assert.equal(ch.source, 'glb')
  ch.drive({ attached: true, style: 'Swing1' })
  ch.update(0.016)
  ch.drive({ attached: false, action: 'air', vy: -3 })
  ch.update(0.016)
  ch.drive({ attached: false, action: 'ground', speed: 9 })
  ch.update(0.016)
  assert.equal(ch.mixer, null)
  assert.equal(Object.keys(ch.actions).length, 0)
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
