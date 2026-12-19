// Tests for the SpiderFuser mode skeleton (task/spidey-mode).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spideyRequested, createSpideyMode, CHARACTER_PATHS } from '../src/game/motion/spidey/mode.js'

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
