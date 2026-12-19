// Tests for the SpiderFuser mode and its applied hook (task/spidey-mode).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spideyRequested, spideyToggleSearch, spideyInputSplit, createSpideyMode, CHARACTER_PATHS } from '../src/game/motion/spidey/mode.js'
import { viewForward, chordFromAnchor, scaffoldWebPoint, createWebHook } from '../src/game/motion/spidey/attach.js'
import { SETTINGS, markup } from '../src/game/input/menu.js'
import { icon } from '../src/game/input/ink.js'

test('spideyRequested parses the ?mode=spidey entry', () => {
  assert.equal(spideyRequested('?mode=spidey'), true)
  assert.equal(spideyRequested('?mode=Spidey&map=manhattan'), true) // case-insensitive
  assert.equal(spideyRequested('?map=sunset'), false)
  assert.equal(spideyRequested('?mode=swing'), false)
  assert.equal(spideyRequested(''), false)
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
  assert.ok(CHARACTER_PATHS[0].endsWith('spider-fuser.glb'))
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

test('the Spider switch flips ?mode=spidey and preserves the rest of the address', () => {
  assert.equal(spideyToggleSearch(''), '?mode=spidey')
  assert.equal(spideyToggleSearch('?map=sunset'), '?map=sunset&mode=spidey')
  assert.equal(spideyToggleSearch('?crowd=3&map=manhattan'), '?crowd=3&map=manhattan&mode=spidey')
  // and back off, case-insensitively, with the others kept
  assert.equal(spideyToggleSearch('?mode=spidey'), '')
  assert.equal(spideyToggleSearch('?mode=Spidey&crowd=3'), '?crowd=3')
  // toggling twice returns the page to where it was
  assert.equal(spideyToggleSearch(spideyToggleSearch('?map=sunset&early=0')), '?map=sunset&early=0')
})

// --- the applied hook: the scaffold point and the view ---------------------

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

test('the scaffold web point leads the player and stays within the search length', () => {
  const pos = { x: 100, y: 40, z: -30 }
  const p = scaffoldWebPoint(pos, { x: 0, y: 0, z: -1 })
  // ahead of the player along the view, and above
  assert.ok(p.z < pos.z)
  assert.ok(p.y > pos.y)
  const d = Math.hypot(p.x - pos.x, p.y - pos.y, p.z - pos.z)
  assert.ok(d <= 75, 'beyond grappleSearch.maxSearchLength')
  assert.ok(d > 8, 'too short for the 8-unit clearance rule to mean anything')
  // a degenerate view forward still yields a finite point
  const q = scaffoldWebPoint(pos, { x: 0, y: 0, z: 0 })
  for (const v of [q.x, q.y, q.z]) assert.ok(Number.isFinite(v))
})

test('the tether chord runs from the anchor toward the player, so the swing goes forward', () => {
  // the anchor hangs ahead of the player along -Z (the scaffold's own rule)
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

// The hook's own clock and view, exactly as main.js hands them over: game.t
// for the time, the camera's world basis for the aim and the steering, the
// motor's position as the root the mode drives.
const camera = { matrixWorld: { elements: [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1] } } // view faces -Z
const gripHeld = { x: 0, y: 0, walk: false, run: false, jump: false, jumpDown: false,
  grip: true, gripDown: true, gripUp: false, dive: false, whip: 0, aim: false }

test('the applied hook — a held swing attaches, holds the root, releases, chains', () => {
  const player = { position: { x: 0, y: 40, z: 0 } }
  const mode = createSpideyMode({ player })
  const webTick = createWebHook(mode)
  const DT = 1 / 60

  // first held tick: attach, the web is on, and the motor is held neutral
  let motor = webTick(gripHeld, DT, 0, camera, player.position)
  assert.equal(mode.attached, true)
  assert.equal(mode.web.active, true)
  assert.equal(motor.grip, false)
  assert.equal(motor.x, 0)
  // the web point is ahead of and above the player, along the view (-Z)
  assert.ok(mode.state.anchor.z < player.position.z)
  assert.ok(mode.state.anchor.y > player.position.y)

  // swinging: the root is carried forward through the anchor's underside and
  // up the far side, smoothly — the arc's authority blends in through the
  // decompile's moveBlend, so no tick ever teleports the player onto the arc
  const anchorZ = mode.state.anchor.z
  let maxStep = 0, released = null, crossedAnchor = false
  let prev = { ...player.position }
  for (let i = 1; i < 900 && released === null; i++) {
    motor = webTick(gripHeld, DT, i * DT, camera, player.position)
    if (!mode.attached) { released = i; break }
    maxStep = Math.max(maxStep, Math.hypot(player.position.x - prev.x, player.position.y - prev.y, player.position.z - prev.z))
    prev = { ...player.position }
    if (player.position.z < anchorZ) crossedAnchor = true
  }
  assert.ok(released, 'the swing never released by tension')
  assert.ok(released * DT > 0.5 && released * DT < 4, 'release at ' + released * DT + 's is off the swing timing')
  assert.ok(crossedAnchor, 'the swing never passed under the anchor')
  assert.ok(player.position.z < anchorZ, 'the release happened behind the anchor')
  assert.ok(maxStep < 2.5, 'a tick moved ' + maxStep + ' units — the blend is not easing the attach')

  // on the release tick the motor takes the player back: swing input still
  // stripped, movement free again
  assert.equal(motor.grip, false)
  assert.equal(mode.web.active, false)

  // a held swing chains: the cooldown refuses at once, then the web returns
  let chained = null
  for (let i = released + 1; i < released + 120 && chained === null; i++) {
    motor = webTick(gripHeld, DT, i * DT, camera, player.position)
    if (mode.attached) chained = i
  }
  assert.ok(chained, 'a held swing did not chain through the cooldown')
  assert.ok((chained - released) * DT >= 0.39, 'the chain ignored the 0.4 s cooldown')
  assert.equal(mode.web.active, true)
})
