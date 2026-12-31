// The idle stretch: only after a long rest, once, and dropped at a touch.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fidget, PATIENCE, LENGTH } from '../src/player/fidget.js'

const rest = {mode:'ground'}
function make() {
  const calls = []
  const player = () => false
  player.play = id => calls.push(id)
  const step = fidget(null, player)
  const run = (seconds, action=rest, speed=0) => {
    for (let i = 0; i < seconds*60; i++) step(1/60, action, speed, false, false)
  }
  return {calls, run}
}

test('she stretches once after a long rest and then stops', () => {
  const {calls, run} = make()
  run(PATIENCE-1); assert.deepEqual(calls, [])
  run(2); assert.deepEqual(calls, ['stretch'])
  run(LENGTH); assert.deepEqual(calls, ['stretch',''])
})

test('a perch, a step or a jump never starts it, and a step ends it', () => {
  for (const [action, speed] of [[{mode:'ground',perched:true},0], [rest,2], [{mode:'jump'},0]]) {
    const {calls, run} = make()
    run(PATIENCE+2, action, speed); assert.deepEqual(calls, [])
  }
  const {calls, run} = make()
  run(PATIENCE+1); run(.1, rest, 3); assert.deepEqual(calls, ['stretch',''])
})

test('long rests take turns: stretch, shooter check, shake-out, and round', () => {
  const {calls, run} = make()
  for (let i = 0; i < 4; i++) run(PATIENCE+LENGTH+1)
  assert.deepEqual(calls.filter(Boolean), ['stretch','webcheck','limber','stretch'])
})
