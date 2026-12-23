// A sprint pressed while climbing a plain flat face turns the climb into
// a run along it. The direction comes from the stick's along-wall steer,
// the speed from the climb's own rise, and the body turns along the wall
// at once — no flickering side, no glancing-entry checks to fail.
import test from 'node:test'
import assert from 'node:assert/strict'
import {createMotor} from '../src/game/motor.js'

const beat = 1/60
const ground = {tag:'building',x:0,y:-1,z:-200,w:600,h:2,d:800}
const tower = (x,z,w,d,h) => ({tag:'building',grip:true,x,y:h/2,z,w,h,d})

// A wide tower face to climb and run along: 60 m wide, 60 m tall, its
// south side at z = -112 — room for the whole run, whatever its pace.
const shapes = [ground,tower(0,-120,60,16,60)]

function play(seconds,input,turn=()=>0) {
  const motor = createMotor({shapes})
  motor.reset([0,0,-108],Math.PI,0)
  const a = motor.action
  const ticks = []
  let t = 0
  for (let i = 1; i <= Math.round(seconds/beat); i++) {
    t = i*beat
    motor.step(t,beat,input(t),turn(t),0)
    ticks.push({t,move:a.move,mode:a.mode,runWall:a.runWall,
      ascent:!!a.ascent,runUp:!!a.runUp,
      vx:motor.velocity.x,vz:motor.velocity.z,vy:motor.velocity.y,
      x:motor.position.x,z:motor.position.z})
  }
  return {motor,ticks}
}

test('a sprint pressed while climbing runs along the wall, the stick choosing the way',()=>{
  // Jog into the face and hold forward: the hands take the wall. Then a
  // diagonal steer builds a lateral drift, and a fresh press of the sprint
  // hands the climb to the runner — the run along the face, not the
  // scamper up it.
  let sprinted = false
  const press = t => t < 1 ? {y:1} : {y:1,x:.8,run:t >= 2 && (sprinted = t >= 2)}
  const {ticks} = play(5,press)
  const climb = ticks.findIndex(k=>k.mode === 'wall')
  assert(climb > 0,'Never took the wall: '+ticks.map(k=>k.mode).filter((m,i,arr)=>m!==arr[i-1]).join(','))
  const ran = ticks.findIndex(k=>k.move === 'wallrun')
  assert(ran > climb,'A sprint on the wall never became a run')
  const at = ticks[ran]
  assert(at.runWall,'The runner has no wall to hold')
  assert(at.mode === 'air','The run lives in the air, not the crawl')
  // The run starts at the climb's own pace, well over the runner's keep.
  assert(Math.hypot(at.vx,at.vz) >= 8,'The run started slow: '+Math.hypot(at.vx,at.vz).toFixed(2))
  // The stick's diagonal chose +x: the run carries the body along the
  // face that way, not into the brick and not up it.
  assert(at.vx > 5,'The run went the wrong way: vx '+at.vx.toFixed(2))
  assert(Math.abs(at.vy) < 9.5,'The run kept the whole climb: vy '+at.vy.toFixed(2))
  // It holds while the stick stays on: half a second of strides, metres
  // covered along the face.
  const held = ticks.slice(ran,ran+30)
  assert(held.length === 30 && held.every(k=>k.move === 'wallrun'),'The run did not hold')
  const along = held.at(-1).x-at.x
  assert(along > 2,'The run covered no ground: '+along.toFixed(2)+' m in half a second')
})

test('a sprint pressed climbing straight up scamperes up the face',()=>{
  // No along-wall steer, no run along the wall: the straight press is the
  // scamper — the body leaves the crawl for a run up the brick, rising at
  // the scamper's own pace, drifting neither way.
  let sprinted = false
  const press = t => t < 1 ? {y:1} : {y:1,run:t >= 2 && (sprinted = t >= 2)}
  const {ticks} = play(4,press)
  const climb = ticks.findIndex(k=>k.mode === 'wall')
  assert(climb > 0,'Never took the wall')
  const up = ticks.findIndex(k=>k.mode === 'air' && k.vy > 10)
  assert(up > climb,'A straight sprint never ran up the face')
  const scampered = ticks.slice(up,up+40)
  assert(scampered.length === 40 && scampered.every(k=>k.vy > 9),'The scamper did not hold its pace')
  assert(scampered.every(k=>k.move !== 'wallrun'),'The scamper is not the along-wall run')
  assert(scampered.every(k=>Math.abs(k.vx)+Math.abs(k.vz) < 3),'The scamper drifted off the vertical')
})

test('a sprint already held on the ground does not fire either run on arrival',()=>{
  // Holding shift into the wall is a climb, the same as ever; only a
  // press made while the wall is in the hands runs or scamperes.
  const press = t => ({y:1,run:true})
  const {ticks} = play(5,press)
  const climb = ticks.findIndex(k=>k.mode === 'wall')
  assert(climb > 0,'Never took the wall')
  assert(ticks.slice(climb).every(k=>k.move !== 'wallrun'),'A held sprint fired the run on contact')
  assert(ticks.slice(climb,climb+60).every(k=>k.mode === 'wall' || k.vy < 9),'A held sprint scampered on contact')
})

test('the run up the face says so: the scamper stamps runUp for the pose layer',()=>{
  // The pose layer draws the scamper only for the run the motor makes on
  // its own — the free run — and the mark rides the whole run while the
  // sprint keeps the pace.
  const press = t => t < 1 ? {y:1} : {y:1,run:t >= 2}
  const {ticks} = play(3,press)
  const up = ticks.findIndex(k=>k.mode==='air' && k.vy > 10)
  assert(up > 0,'Never ran up the face')
  assert(ticks[up].runUp,'The scamper did not stamp runUp')
  assert(ticks[up].ascent,'The scamper has no ascent to draw from')
  const held = ticks.slice(up,up+40).filter(k=>k.vy > 9)
  assert(held.length > 20 && held.every(k=>k.runUp),'The free run lost its mark mid-run')
})

test('a wall met with the swing button held climbs by the hands, not the scamper',()=>{
  // The square-on flight meets the wall running first (the scramble, the
  // free run — its mark is right), and the moment the swing button takes
  // over the same face is climbed by the hands: the reach the game has
  // always drawn, with the free-run mark gone.
  const press = t => t < .45 ? {y:1,jump:true} : {y:1,grip:true}
  const {ticks} = play(4,press)
  const free = ticks.find(k=>k.ascent && k.runUp)
  assert(free,'The square-on flight never ran: '+ticks.map(k=>k.mode).filter((m,i,arr)=>m!==arr[i-1]).join(','))
  const held = ticks.findIndex(k=>k.t >= .55 && k.ascent && k.mode==='air')
  assert(held > 0,'The swing button never took the climb over')
  const band = ticks.slice(held,held+60).filter(k=>k.ascent)
  assert(band.length > 30,'The held climb did not hold: '+band.length)
  assert(band.every(k=>!k.runUp),'The held climb drew as the scamper')
})

test('a straight sprint press keeps the scamper even when the climb carries drift',()=>{
  // The climb was steering sideways; the press was not. The drift belongs
  // to the climb, not the ask — the straight press is the scamper, never
  // the along-wall run.
  const press = t => t < 1 ? {y:1} : {y:1,x:t < 2 ? .8 : 0,run:t >= 2 && t < 2.05}
  const {ticks} = play(3.5,press)
  const climb = ticks.findIndex(k=>k.mode==='wall')
  assert(climb > 0,'Never took the wall')
  const up = ticks.findIndex((k,i)=>i>climb && k.mode==='air' && k.vy > 10)
  assert(up > climb,'A straight press over drift never scampered')
  assert(ticks.slice(up,up+30).every(k=>k.move!=='wallrun'),
    'The drift stole the straight press into the along-wall run')
})
