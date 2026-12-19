// The captured mouse: every move a hand makes turns the view as it comes,
// and a lone move no hand could make turns it not at all.
import test from 'node:test'
import assert from 'node:assert/strict'
import { steady } from '../src/game/input/steady.js'
import { pointers } from '../src/game/input/pointers.js'

// Events as a browser sends them: [dx, dy, time in ms].
function play(events, hand = steady()) {
  const out = []
  for (const [dx, dy, time] of events) out.push(hand.take(dx, dy, time))
  return out
}
const sum = moves => moves.reduce((a, m) => m ? [a[0]+m.dx, a[1]+m.dy] : a, [0, 0])

// A flick: the hand speeds up and slows down again over `frames` events
// `every` milliseconds apart, `peak` pixels at its fastest, with a little
// drift down and the uneven steps a real sensor gives.
function flick({frames, every, peak, side = 1, start = 1000}) {
  const events = []
  for (let i = 0; i < frames; i++) {
    const s = Math.sin(Math.PI*(i+.5)/frames)**2
    const wobble = 1 + .08*Math.sin(i*2.3)
    events.push([Math.round(side*peak*s*wobble), Math.round(peak*s*.12), start + i*every])
  }
  return events
}
// A slow steady pan, as when lining up a swing.
function pan({frames, every, step, start = 1000}) {
  return Array.from({length:frames}, (_, i) => [step + (i % 3) - 1, (i % 4) - 2, start + i*every])
}

test('flicks of every speed and polling rate turn the view exactly as they come', () => {
  const flicks = [
    // Coalesced to the display: one event a frame at 60, 144 and 240 Hz.
    flick({frames:12, every:1000/60, peak:300}),
    flick({frames:14, every:1000/60, peak:140, side:-1}),
    flick({frames:28, every:1000/144, peak:130}),
    flick({frames:45, every:1000/240, peak:80, side:-1}),
    // Every report of a 1000 Hz and a 125 Hz mouse.
    flick({frames:180, every:1, peak:22}),
    flick({frames:24, every:8, peak:200}),
  ]
  for (const events of flicks) {
    const out = play(events)
    out.forEach((m, i) => assert.deepEqual(m, {dx:events[i][0], dy:events[i][1]}, 'event '+i+' of '+events.length))
  }
  // Back and forth with no rest, as when checking both sides of a street.
  const there = flick({frames:10, every:1000/60, peak:250})
  const back = flick({frames:10, every:1000/60, peak:250, side:-1, start:1000+10*1000/60})
  const events = [...there, ...back]
  assert.deepEqual(play(events), events.map(([dx, dy]) => ({dx, dy})))
})

test('a long frame mid-flick brings its whole move at once, and it is taken', () => {
  const events = flick({frames:12, every:1000/60, peak:200})
  // The page stalls for a tenth of a second at the height of the flick:
  // the browser sends what the mouse did meanwhile as one move.
  const stalled = [...events.slice(0, 6), [1150, 140, events[5][2] + 100], ...events.slice(6).map(([x, y, t]) => [x, y, t + 100])]
  assert.deepEqual(play(stalled), stalled.map(([dx, dy]) => ({dx, dy})))
})

test('a lone huge move during a slow pan is dropped, and nothing else is', () => {
  const events = pan({frames:30, every:1000/60, step:9})
  // The kind of move that snapped the view: some 340 pixels, about 50
  // degrees, in one event among moves of a few pixels.
  const spiked = [...events.slice(0, 15), [342, -110, events[14][2] + 2], ...events.slice(15)]
  const out = play(spiked)
  assert.equal(out[15], null)
  assert.deepEqual(sum(out), sum(events.map(([dx, dy]) => ({dx, dy}))))
  // The other way, and straight down, alike.
  for (const spike of [[-1500, 0], [0, 900], [-640, 512]]) {
    const out = play([...events.slice(0, 10), [...spike, events[9][2] + 3], ...events.slice(10)])
    assert.equal(out[10], null)
    assert.deepEqual(sum(out), sum(events.map(([dx, dy]) => ({dx, dy}))))
  }
})

test('a lone huge move in the middle of a fast flick is dropped', () => {
  const events = flick({frames:16, every:1000/60, peak:120})
  const spiked = [...events.slice(0, 8), [-1800, 30, events[7][2] + 1], ...events.slice(8)]
  const out = play(spiked)
  assert.equal(out[8], null)
  assert.deepEqual(sum(out), sum(events.map(([dx, dy]) => ({dx, dy}))))
})

test('the first move after a capture or a lost focus is held to what a hand can do', () => {
  const hand = steady()
  play(flick({frames:10, every:1000/60, peak:250}), hand)
  // The capture changes, or the page loses focus: the past says nothing.
  hand.reset()
  // The cursor's jump to the middle of the window, reported as a move.
  const out = play([[-620, 245, 5000], [3, 1, 5016], [4, 0, 5033]], hand)
  assert.deepEqual(out, [null, {dx:3, dy:1}, {dx:4, dy:0}])
})

test('a hand that starts harder than the limit loses nothing, only one event of time', () => {
  // From rest straight to over 200 pixels a frame: held back one event,
  // then taken with the next, which carries on the same way.
  const events = [[2, 0, 1000], [0, 0, 1100], [230, 20, 1116], [330, 25, 1133], [310, 20, 1150], [150, 10, 1166], [40, 0, 1183]]
  const out = play(events)
  assert.equal(out[2], null)
  assert.deepEqual(out[3], {dx:560, dy:45})
  assert.deepEqual(sum(out), sum(events.map(([dx, dy]) => ({dx, dy}))))
})

test('the captured mouse turns the view only by what the hand did', () => {
  const listeners = []
  const on = (target, type, fn) => listeners.push({target, type, fn})
  const node = () => ({nodeType:1, closest:() => null, classList:{add(){}, remove(){}}, addEventListener(){}})
  const canvas = node(), pad = {...node(), querySelectorAll:() => [{...node(), dataset:{hold:'grip'}}]}
  const page = {pointerLockElement:canvas}, view = {}
  const saved = {document:globalThis.document, window:globalThis.window}
  Object.assign(globalThis, {document:page, window:view})
  try {
    const pointer = pointers(on, canvas, {paused:false}, {}, {pad})
    const fire = (target, type, event) => { for (const l of listeners) if (l.target === target && l.type === type) l.fn(event) }
    fire(page, 'pointerlockchange', {})
    const move = (movementX, movementY, timeStamp) => fire(view, 'mousemove', {movementX, movementY, timeStamp})
    for (let i = 0; i < 10; i++) move(6, 1, 1000 + i*16)
    move(-480, 130, 1170)
    for (let i = 0; i < 5; i++) move(6, 1, 1180 + i*16)
    const turned = pointer.look(1/60)
    assert(Math.abs(turned.dx - -15*6*.0026) < 1e-9, 'turned by '+turned.dx)
    assert(Math.abs(turned.dy - 15*.00225) < 1e-9)
    // A flick right after is taken whole.
    const events = flick({frames:12, every:1000/60, peak:300, start:1300})
    for (const [x, y, t] of events) move(x, y, t)
    const flicked = pointer.look(1/60)
    assert(Math.abs(flicked.dx - -sum(events.map(([dx, dy]) => ({dx, dy})))[0]*.0026) < 1e-9)
  } finally { Object.assign(globalThis, saved) }
})
