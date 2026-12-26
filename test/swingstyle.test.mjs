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

test('the plumb, the swan and a held catch keep their own shapes', () => {
  for (const over of [{style:7}, {style:8}, {style:9}, {style:10}, {style:42}, {hold:0}]) {
    assert.equal(at({...over}).whip, 0)
    assert.equal(at({...over, ahead:.9}).open, 0)
  }
})

test('the opening leaves the arms and torso alone', () => {
  const angles = Object.fromEntries(['lean','fold','reach','spread','elbow','longLift','longKnee',
    'longOpen','longToe','shortLift','shortKnee','shortOpen','shortToe'].map(k => [k, 10]))
  styleSwing(angles, {ahead:.9, speed:5, climb:8, hold:1, style:0})
  for (const k of ['lean','fold','reach','spread','elbow']) assert.equal(angles[k], 10)
  assert(angles.longLift > 40)
})
