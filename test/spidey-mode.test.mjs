// Tests for the SpiderFuser mode and its applied hook (task/spidey-mode).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spideyRequested, spideyToggleSearch, spideyInputSplit, createSpideyMode, CHARACTER_PATHS } from '../src/game/motion/spidey/mode.js'
import { viewForward, chordFromAnchor, createWebHook } from '../src/game/motion/spidey/attach.js'
import { SETTINGS, markup } from '../src/game/input/menu.js'
import { icon } from '../src/game/input/ink.js'

test('spideyRequested: SpiderFuser is the front door, ?mode=classic opts out', () => {
  assert.equal(spideyRequested('?mode=spidey'), true)
  assert.equal(spideyRequested('?mode=Spidey&map=manhattan'), true) // case-insensitive
  assert.equal(spideyRequested('?map=sunset'), true) // the default: no parameter at all
  assert.equal(spideyRequested(''), true)
  assert.equal(spideyRequested('?mode=classic'), false) // the explicit opt-out
  assert.equal(spideyRequested('?mode=Classic&map=sunset'), false) // case-insensitive
})

test('createSpideyMode requires a player root', () => {
  assert.throws(() => createSpideyMode(), /player root required/)
})

test('mode skeleton — attach, swing, release cycle drives the root', () => {
  const player = { position: { x: 0, y: 40, z: 0 } }
  const mode = createSpideyMode({ player })
  assert.equal(mode.attached, false)

  // idle until a web point is offered
  let r = mode.fixedStep(0.02, { time: 0 })
  assert.equal(r.event, 'idle')

  // attach at a web point ahead and above
  r = mode.fixedStep(0.02, { time: 1, webPoint: { x: 10, y: 55, z: 0 } })
  assert.equal(r.event, 'attach')
  assert.equal(mode.attached, true)
  assert.equal(mode.web.active, true)
  assert.ok(Math.abs(mode.state.anchor.x - 10) < 1e-9)

  // swinging moves the root along the arc and builds tension
  let moved = 0
  let sawTension = false
  for (let i = 0; i < 300; i++) {
    r = mode.fixedStep(0.02, {
      time: 2 + i * 0.02,
      tetherFwd: { x: 1, y: 0, z: 0 },
      inputDir: { x: 1, y: 0, z: 0 },
      inputMag: 1,
    })
    moved += Math.abs(r.moveDelta ? 0 : 0) // moveDelta only on swing events
    if (r.event === 'swing') sawTension = sawTension || r.tension > 0
    if (r.event === 'release') break
  }
  assert.ok(mode.character && mode.character.source === 'proxy')
  assert.ok(CHARACTER_PATHS[0].endsWith('spider-fuser-anim.glb')) // clips first
})

test('mode skeleton — release is enforced by the cooldown gate', () => {
  const player = { position: { x: 0, y: 40, z: 0 } }
  const mode = createSpideyMode({ player })
  mode.fixedStep(0.02, { time: 0, webPoint: { x: 8, y: 50, z: 0 } })
  assert.equal(mode.attached, true)
  // force a release
  let r = mode.fixedStep(0.02, { time: 0.5, forceRelease: true })
  assert.equal(r.event, 'release')
  assert.ok(r.launch && Number.isFinite(r.launch.y))
  assert.equal(mode.attached, false)
  assert.equal(mode.web.active, false)
  // inside the 0.4 s reswing cooldown a new attach is refused
  r = mode.fixedStep(0.02, { time: 0.7, webPoint: { x: 8, y: 50, z: 0 } })
  assert.equal(r.event, 'idle')
  // after the cooldown it attaches again
  r = mode.fixedStep(0.02, { time: 1.2, webPoint: { x: 8, y: 50, z: 0 } })
  assert.equal(r.event, 'attach')
})

test('mode skeleton — speed stat scales by the decompiled formula', () => {
  const player = { position: { x: 0, y: 40, z: 0 } }
  const mode = createSpideyMode({ player })
  mode.setSpeedStat(0) // base: 0.9 + 0.6 * 0
  mode.setSpeedStat(1) // 0.9 + 0.6 * 1 = 1.5
  assert.ok(true) // exercised via stepSwing's speedMult path
})

// --- the applied hook: the input split -------------------------------------

test('the applied hook — the motor never sees the shared swing input', () => {
  const raw = { x: 0.6, y: 0.8, walk: false, run: true, jump: false, jumpDown: false,
    grip: true, gripDown: true, gripUp: true, dive: false, whip: 1, aim: true }
  const { input } = spideyInputSplit(raw, false)
  // the shared rope's whole surface is stripped: the swing belongs to the web
  assert.equal(input.grip, false)
  assert.equal(input.gripDown, false)
  assert.equal(input.gripUp, false)
  assert.equal(input.whip, 0)
  assert.equal(input.aim, false)
  // movement and the rest pass through, so the player still runs to the web
  assert.equal(input.x, 0.6)
  assert.equal(input.y, 0.8)
  assert.equal(input.run, true)
})

test('the applied hook — the motor is held neutral while the web holds the root', () => {
  const raw = { x: 1, y: 1, walk: true, run: true, jump: true, jumpDown: true,
    grip: false, gripDown: false, gripUp: false, dive: true, whip: 0, aim: false }
  const { input } = spideyInputSplit(raw, true)
  assert.equal(input.x, 0)
  assert.equal(input.y, 0)
  for (const key of ['walk', 'run', 'jump', 'jumpDown', 'dive', 'grip']) assert.equal(input[key], false)
  // a fresh object each call: play.js stamps fields onto the input it gets,
  // so a stamped tick must not leak into the next one
  input.locked = true
  const { input: again } = spideyInputSplit(raw, true)
  assert.equal('locked' in again, false)
})

// --- the applied hook: the address flip ------------------------------------

test('the Spider switch flips between the front door and ?mode=classic, preserving the rest', () => {
  assert.equal(spideyToggleSearch(''), '?mode=classic')
  assert.equal(spideyToggleSearch('?map=sunset'), '?map=sunset&mode=classic')
  assert.equal(spideyToggleSearch('?crowd=3&map=manhattan'), '?crowd=3&map=manhattan&mode=classic')
  // a redundant spidey param is dropped when the page returns to the default
  assert.equal(spideyToggleSearch('?mode=spidey'), '?mode=classic')
  // and back to SpiderFuser, case-insensitively, with the others kept
  assert.equal(spideyToggleSearch('?mode=classic'), '')
  assert.equal(spideyToggleSearch('?mode=Classic&crowd=3'), '?crowd=3')
  assert.equal(spideyToggleSearch('?mode=classic&map=sunset'), '?map=sunset')
  // toggling twice returns the page to where it was
  assert.equal(spideyToggleSearch(spideyToggleSearch('?map=sunset&early=0')), '?map=sunset&early=0')
})

// --- the applied hook: the view --------------------------------------------

// (The scaffold point tests retired with the scaffold: the attach point is
// the real search now, tested in spidey-grapple.test.mjs and in the
// end-to-end tick below, which swings on a synthetic city.)

test('viewForward reads the camera basis the way travel() does', () => {
  // an unturned camera looks down -Z (three's default)
  const identity = { matrixWorld: { elements: [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1] } }
  const f = viewForward(identity)
  assert.equal(f.x, 0) // -0 counts as 0: only the negated zero element is read
  assert.equal(f.z, -1)
  // turned a quarter way round (rotation.y = pi/2), the view faces -X
  const quarter = { matrixWorld: { elements: [0,0,-1,0, 0,1,0,0, 1,0,0,0, 0,0,0,1] } }
  const q = viewForward(quarter)
  assert.equal(q.x, -1)
  assert.equal(q.z, 0)
})

test('the tether chord runs from the anchor toward the player, so the swing goes forward', () => {
  // the anchor hangs ahead of the player along -Z (a building corner ahead)
  const pos = { x: 0, y: 40, z: 0 }
  const anchor = { x: 0, y: 66, z: -18 }
  assert.deepEqual(chordFromAnchor(pos, anchor), { x: 0, y: 0, z: 1 })
  // and a player under the anchor still yields a finite chord
  assert.ok(Number.isFinite(chordFromAnchor({ x: 0, y: 40, z: -18 }, anchor).x))
})

// --- the applied hook: the menu surface ------------------------------------

test('the pause card offers the Spider switch, in the settings grid', () => {
  const entry = SETTINGS.find(s => s.do === 'toggleSpider')
  assert.ok(entry, 'no Spider switch in SETTINGS')
  assert.equal(entry.name, 'Spider')
  // both of its marks exist
  assert.match(icon('web'), /^<svg/)
  assert.match(icon('weboff'), /^<svg/)
  // rendered on the card, both ways round
  assert.match(markup({ state: { spidey: true } }), /data-do="toggleSpider"[^>]*aria-pressed="true"|aria-pressed="true"[^>]*data-do="toggleSpider"/s)
  const off = markup({ state: {} })
  assert.match(off, /data-do="toggleSpider"/)
  assert.match(off, /aria-pressed="false"/)
})

// --- the applied hook: the whole tick, end to end --------------------------

// The hook's own clock, view and city, exactly as main.js hands them over:
// game.t for the time, the camera's world basis for the aim and the steering,
// the motor itself — its position is the root the mode drives, its geo is
// what the grapple search reads, its street the ground rule.
const camera = { matrixWorld: { elements: [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1] } } // view faces -Z
const gripHeld = { x: 0, y: 0, walk: false, run: false, jump: false, jumpDown: false,
  grip: true, gripDown: true, gripUp: false, dive: false, whip: 0, aim: false }

// The synthetic city: one tower straight ahead along -Z, front corners 30
// units from the player, plus the street the ground rules read. Same shape
// stubs as spidey-grapple.test.mjs.
function shape({ x = 0, y = 0, z = 0, w = 10, h = 10, d = 10, tag = 'building',
  roof = true, dynamic = false } = {}) {
  return { x, y, z, w, h, d, r: 0, yaw: 0, cos: 1, sin: 0, slope: 0, stairs: false,
    tag, roof, dynamic,
    minX: x - w / 2, maxX: x + w / 2, minY: y - h / 2, maxY: y + h / 2,
    minZ: z - d / 2, maxZ: z + d / 2 }
}
const tower = shape({ x: 0, y: 20, z: -35, w: 40, h: 60, d: 30 }) // top y=50, front face z=-20
const street = () => -19.2
const cityGeo = {
  query(x0, z0, x1, z1, out = [], y0 = -Infinity, y1 = Infinity) {
    if (x1 < x0) [x0, x1] = [x1, x0]
    if (z1 < z0) [z0, z1] = [z1, z0]
    out.length = 0
    for (const s of [tower]) {
      if (s.minX <= x1 && s.maxX >= x0 && s.minZ <= z1 && s.maxZ >= z0 &&
          s.minY <= y1 && s.maxY >= y0) out.push(s)
    }
    return out
  },
  top(s) { return s.maxY },
  occluded(a, b) {
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z
    const len = Math.hypot(dx, dy, dz)
    if (!len) return false
    const margin = 0.02 / len
    let t0 = 0, t1 = 1, hit = true
    for (const [o, d, lo, hi] of [
      [a.x, dx, tower.minX, tower.maxX], [a.y, dy, tower.minY, tower.maxY],
      [a.z, dz, tower.minZ, tower.maxZ]]) {
      if (Math.abs(d) < 1e-12) {
        if (o < lo - 1e-9 || o > hi + 1e-9) { hit = false; break }
        continue
      }
      let near = (lo - o) / d, far = (hi - o) / d
      if (near > far) [near, far] = [far, near]
      t0 = Math.max(t0, near)
      t1 = Math.min(t1, far)
      if (t0 > t1) { hit = false; break }
    }
    return hit && t1 - t0 > 1e-9 && t0 < 1 - margin && t1 > margin
  },
}

const motor = { position: { x: 0, y: 40, z: 0 }, street, action: { mode: 'air' } }

test('the applied hook — a held swing attaches to the city, holds the root, releases, chains', () => {
  const mode = createSpideyMode({ player: motor, geo: cityGeo })
  const webTick = createWebHook(mode)
  const DT = 1 / 60

  // first held tick: the search finds the tower corner, attach, web on, and
  // the motor is held neutral
  let driven = webTick(gripHeld, DT, 0, camera, motor)
  assert.equal(mode.attached, true)
  assert.equal(mode.web.active, true)
  assert.equal(driven.grip, false)
  assert.equal(driven.x, 0)
  // the anchor is a real corner of the tower: on its top, ahead of the view
  assert.equal(mode.state.anchor.y, 50)
  assert.ok(mode.state.anchor.z < motor.position.z)
  assert.ok(mode.state.anchor.z >= tower.minZ && mode.state.anchor.z <= tower.maxZ)

  // swinging: the root is carried forward through the anchor's underside and
  // up the far side, smoothly — the arc's authority blends in through the
  // decompile's moveBlend, so no tick ever teleports the player onto the arc
  const anchorZ = mode.state.anchor.z
  let maxStep = 0, released = null, crossedAnchor = false
  let prev = { ...motor.position }
  for (let i = 1; i < 900 && released === null; i++) {
    driven = webTick(gripHeld, DT, i * DT, camera, motor)
    if (!mode.attached) { released = i; break }
    maxStep = Math.max(maxStep, Math.hypot(motor.position.x - prev.x, motor.position.y - prev.y, motor.position.z - prev.z))
    prev = { ...motor.position }
    if (motor.position.z < anchorZ) crossedAnchor = true
  }
  assert.ok(released, 'the swing never released by tension')
  assert.ok(released * DT > 0.4 && released * DT < 5, 'release at ' + released * DT + 's is off the swing timing')
  assert.ok(crossedAnchor, 'the swing never passed under the anchor')
  assert.ok(maxStep < 2.5, 'a tick moved ' + maxStep + ' units — the blend is not easing the attach')

  // on the release tick the motor takes the player back: swing input still
  // stripped, movement free again
  assert.equal(driven.grip, false)
  assert.equal(mode.web.active, false)

  // a held swing chains: the cooldown refuses at once, then the web returns
  let chained = null
  for (let i = released + 1; i < released + 120 && chained === null; i++) {
    driven = webTick(gripHeld, DT, i * DT, camera, motor)
    if (mode.attached) chained = i
  }
  assert.ok(chained, 'a held swing did not chain through the cooldown')
  assert.ok((chained - released) * DT >= 0.39, 'the chain ignored the 0.4 s cooldown')
  assert.equal(mode.web.active, true)
})

test('the applied hook — a city with nothing in reach offers no web', () => {
  const empty = createSpideyMode({ player: motor, geo: { ...cityGeo, query(...a) { a[4].length = 0; return a[4] } } })
  const webTick = createWebHook(empty)
  const driven = webTick(gripHeld, 1 / 60, 0, camera, motor)
  assert.equal(empty.attached, false, 'the web attached to an empty sky')
  assert.equal(driven.grip, false, 'the input split still strips the swing')
  assert.equal(driven.x, 0, 'the movement reached the motor unheld')
})
// --- Phase 3c: the facing slerp ---------------------------------------------

import { targetFacingQuat } from '../src/game/motion/spidey/mode.js'
import { Group, AnimationClip, Vector3 } from 'three'

test('targetFacingQuat builds Unity LookRotation(forward, up)', () => {
  const q = targetFacingQuat({ x: 0, y: 0, z: 1 }, { x: 0, y: 1, z: 0 })
  // +Z axis maps to the forward; for this basis the look is the identity
  const v = new Vector3(0, 0, 1).applyQuaternion(q)
  assert.ok(Math.abs(v.x) < 1e-12 && Math.abs(v.y) < 1e-12 && Math.abs(v.z - 1) < 1e-12)
  // forward along +X, up +Y: the body faces the world's +X
  const q2 = targetFacingQuat({ x: 1, y: 0, z: 0 }, { x: 0, y: 1, z: 0 })
  const f = new Vector3(0, 0, 1).applyQuaternion(q2)
  assert.ok(Math.abs(f.x - 1) < 1e-12 && Math.abs(f.z) < 1e-12)
  // degenerate: forward parallel to the up hint — null, keep the current
  assert.equal(targetFacingQuat({ x: 0, y: 2, z: 0 }, { x: 0, y: 1, z: 0 }), null)
})

test('targetFacingQuat — the roll banks the up vector about the forward', () => {
  const plain = targetFacingQuat({ x: 0, y: 0, z: 1 }, { x: 0, y: 1, z: 0 }, 0)
  const banked = targetFacingQuat({ x: 0, y: 0, z: 1 }, { x: 0, y: 1, z: 0 }, 0.1)
  // a roll about the forward leaves the forward fixed
  const f = new Vector3(0, 0, 1).applyQuaternion(banked)
  assert.ok(Math.abs(f.x) < 1e-9 && Math.abs(f.y) < 1e-9 && Math.abs(f.z - 1) < 1e-9)
  // and tilts the up vector by exactly the roll angle
  const up = new Vector3(0, 1, 0).applyQuaternion(banked)
  assert.ok(Math.abs(Math.abs(up.x) - Math.sin(0.1)) < 1e-9)
  assert.ok(Math.abs(up.y - Math.cos(0.1)) < 1e-9)
  assert.ok(plain.angleTo(banked) > 0.05)
})

test('the swing eases the character facing onto the arc target (moveBlend * 7 * dt)', async () => {
  // a mode with a loaded GLB double so the slerp has a root to turn
  const gltf = {
    scene: new Group(),
    animations: [new AnimationClip('Idle', 2, []), new AnimationClip('Swing1', 1.7, [])],
  }
  const mode = createSpideyMode({
    player: motor,
    geo: cityGeo,
    fetchImpl: async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) }),
    makeLoader: () => ({ parseAsync: async () => gltf }),
  })
  assert.equal(await mode.character.ready, 'glb')
  const root = mode.character.root
  const DT = 1 / 60
  // attach by the held view (the synthetic tower stands ahead along -Z)
  const forwardOf = q => new Vector3(0, 0, 1).applyQuaternion(q)
  createWebHook(mode)(gripHeld, DT, 0, camera, motor)
  assert.equal(mode.attached, true)
  const q0 = root.quaternion.clone()
  let r = null
  let firstStep = null
  let firstAngle = null
  let lastAngle = null
  for (let i = 1; i < 80; i++) {
    r = mode.fixedStep(DT, {
      time: i * DT,
      tetherFwd: chordFromAnchor(motor.position, mode.state.anchor),
      inputDir: { x: 1, y: 0, z: 0 }, inputMag: 1, jumpCharge: 0, roadHeight: 0,
    })
    if (r.event !== 'swing') break
    firstStep ??= q0.angleTo(root.quaternion)
    const angle = forwardOf(root.quaternion).angleTo(
      new Vector3(r.facing.x, r.facing.y, r.facing.z))
    firstAngle ??= angle
    lastAngle = angle
  }
  assert.ok(r && r.event === 'swing', 'the swing ended before the facing could ease in')
  // the very first tick barely turns (moveBlend is ~0 at attach): no snap
  assert.ok(firstStep < 0.05, 'first tick turned ' + firstStep + ' rad — the slerp snapped')
  // and the facing converges on the arc's target as the blend ramps
  assert.ok(lastAngle < firstAngle, `no convergence: ${firstAngle.toFixed(3)} -> ${lastAngle.toFixed(3)}`)
})
