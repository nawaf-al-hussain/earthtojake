// The two arc accents: where on the swing each one speaks, and who it spares.
import test from 'node:test'
import assert from 'node:assert/strict'
import { accents, styleSwing } from '../src/player/swingstyle.js'

const at = over => accents({ahead:0, speed:30, climb:8, hold:1, style:0, ...over})

test('the whip lives under the anchor and needs speed', () => {
  assert(at({}).whip > .8)
  assert.equal(at({speed:5}).whip, 0)
  assert.equal(at({ahead:-.8}).whip, 0)
})

test('the legs open only while climbing out in front', () => {
  assert(at({ahead:.9}).open > .8)
  assert.equal(at({ahead:.9, climb:0}).open, 0)
  assert.equal(at({ahead:-.5}).open, 0)
})

test('every listed family speaks; an unlisted one and a held catch do not', () => {
  for (let style=7; style<14; style++) {
    assert(at({style}).whip > 0)
    assert(at({style, ahead:.9}).open > 0)
  }
  for (const over of [{style:42}, {hold:0}]) {
    assert.equal(at({...over}).whip, 0)
    assert.equal(at({...over, ahead:.9}).open, 0)
  }
})

test('the held lines keep softer voices, the pose takes open freer', () => {
  // The kite loads at about a third of the reach's voice; the helix opens
  // softer than the kite, the sail freer than both.
  assert(at({style:13}).whip > .2)
  assert(at({style:13}).whip < at({style:0}).whip*.5)
  assert(at({style:10, ahead:.9}).open < at({style:13, ahead:.9}).open)
  assert(at({style:11, ahead:.9}).open > at({style:13, ahead:.9}).open)
})

test('the opening leaves the arms and torso alone', () => {
  const angles = Object.fromEntries(['lean','fold','reach','spread','elbow','longLift','longKnee',
    'longOpen','longToe','shortLift','shortKnee','shortOpen','shortToe'].map(k => [k, 10]))
  styleSwing(angles, {ahead:.9, speed:5, climb:8, hold:1, style:0})
  for (const k of ['lean','fold','reach','spread','elbow']) assert.equal(angles[k], 10)
  assert(angles.longLift > 40)
})
