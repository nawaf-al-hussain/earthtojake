// The ground run's weight: build-up, braking, arcs and reversals.
import test from 'node:test'
import assert from 'node:assert/strict'
import { momentum } from '../src/game/motion/momentum.js'

const dt = 1/60
function run(from, to, frames, input={run:true}) {
  let v = from, travelled = 0
  for (let i = 0; i < frames; i++) {
    v = momentum(v[0],v[1],to[0],to[1],dt,input)
    travelled += Math.hypot(...v)*dt
  }
  return { v, speed: Math.hypot(...v), travelled }
}

test('she builds up to a run over a few steps, not at once', () => {
  // The owner's retune: the sprint push 24→60. Off the mark inside a
  // stride — six frames carry her past a walk's pace — yet never a jump
  // to full pace, and the stop and the arc keep their own room.
  const six = run([0,0],[0,7.6],6).speed
  assert(six > 4 && six < 7.6, `six frames of build-up: ${six}`)
  assert(run([0,0],[0,7.6],40).speed > 7.5)
})

test('a stop takes room but never much of it', () => {
  for (const pace of [7.6, 12]) {
    const out = run([0,pace],[0,0],60)
    assert(out.speed === 0 && out.travelled > .4 && out.travelled < 2.2, `${pace}: ${out.travelled}`)
  }
})

test('a turn is an arc, wider at a sprint', () => {
  const heading = v => Math.abs(Math.atan2(v[0],v[1]))
  const jog = heading(run([0,7.6],[7.6,0],6).v), sprint = heading(run([0,17.4],[17.4,0],6).v)
  assert(jog > sprint && sprint > .2 && jog < 1.5)
})

test('reversing brakes first and then goes back', () => {
  assert(run([0,7.6],[0,-7.6],4).v[1] > 0)
  assert(run([0,7.6],[0,-7.6],60).v[1] < -7)
})

test('beside a drop the stop bites at once', () => {
  const stop = edge => {
    let v = [0,7.6], travelled = 0
    for (let i = 0; i < 60; i++) { v = momentum(v[0],v[1],0,0,dt,{run:true},edge); travelled += Math.hypot(...v)*dt }
    return travelled
  }
  assert(stop(true) < .25 && stop(false) > .6, `${stop(true)} ${stop(false)}`)
})
