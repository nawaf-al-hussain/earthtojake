// The ground run's carriage: starts, stops, turns and reversals.
import test from 'node:test'
import assert from 'node:assert/strict'
import { locomotion } from '../src/player/locomotion.js'

const dt = 1/60
function settled(yaw, speed) {
  const step = locomotion()
  step(yaw, speed, dt, true)
  return step
}

test('a steady run carries nothing extra', () => {
  const out = settled(0, 7.6)(0, 7.6, dt)
  for (const key of ['bank', 'twist', 'pitch', 'dip', 'flare']) assert(Math.abs(out[key]) < 1e-9, key)
})

test('off the mark she leans in, and to stop she sits back', () => {
  assert(settled(0, 0)(0, 7.6, dt).pitch > .2)
  const stop = settled(0, 7.6)(0, 0, dt)
  assert(stop.pitch < -.25 && stop.dip > .05)
})

test('a turn banks to its own side and the bank dies away', () => {
  const left = settled(0, 7.6)(1.2, 7.6, dt), right = settled(0, 7.6)(-1.2, 7.6, dt)
  assert(left.bank < -.2 && right.bank > .2)
  const step = settled(0, 7.6)
  let out
  for (let i = 0; i < 90; i++) out = step(1.2, 7.6, dt)
  assert(Math.abs(out.bank) < .02)
})

test('a reversal plants low, and a turn on the spot does not bank', () => {
  assert(settled(0, 7.6)(Math.PI, 7.6, dt).pivot > .9)
  const still = settled(0, 0)(Math.PI, 0, dt)
  assert.equal(still.pivot, 0)
  assert.equal(Math.abs(still.bank), 0)
})

test('only a stop or reversal out of a run plants the feet', () => {
  assert(settled(0, 7.6)(0, 0, dt).plant > .8)
  assert(settled(0, 7.6)(Math.PI, 7.6, dt).plant > .8)
  assert.equal(settled(0, 2.5)(0, 0, dt).plant, 0)
  assert.equal(settled(0, 7.6)(0, 7.6, dt).plant, 0)
})
