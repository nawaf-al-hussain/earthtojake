// The wall runs, after the sprint vocabulary left: the along-wall run is
// made only where it always was — a glance off the street or out of a
// flight — and a sprint pressed against a wall is the crawl, as ever. The
// square-on flight's free run up a face keeps the reach it always drew.
import test from 'node:test'
import assert from 'node:assert/strict'
import {createMotor} from '../src/game/motor.js'

const beat = 1/60
const ground = {tag:'building',x:0,y:-1,z:-200,w:600,h:2,d:800}
const tower = (x,z,w,d,h) => ({tag:'building',grip:true,x,y:h/2,z,w,h,d})

// A wide tower face to climb: 60 m wide, 60 m tall, its south side at
// z = -112 — room for the whole run, whatever its pace.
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
      ascent:!!a.ascent,hoist:a.hoist,
      vx:motor.velocity.x,vz:motor.velocity.z,vy:motor.velocity.y,
      x:motor.position.x,z:motor.position.z,y:motor.position.y})
  }
  return {motor,ticks}
}

test('a sprint pressed while clinging keeps the crawl it always was',()=>{
  // Jog into the face and hold forward: the hands take the wall. A fresh
  // press of the sprint, straight or steered along the face, changes
  // nothing — the crawl climbs, and no run is asked for.
  const press = t => t < 1 ? {y:1} : {y:1,x:.8,run:t >= 2 && t < 2.2}
  const {ticks} = play(5,press)
  const climb = ticks.findIndex(k=>k.mode === 'wall')
  assert(climb > 0,'Never took the wall: '+ticks.map(k=>k.mode).filter((m,i,arr)=>m!==arr[i-1]).join(','))
  const after = ticks.slice(climb)
  assert(after.every(k=>k.move !== 'wallrun'),'A sprint on the wall made a run')
  assert(after.every(k=>!k.runWall),'A sprint on the wall woke the runner')
  // The climb keeps rising at its own pace, sprint or not.
  const band = after.slice(10,70).filter(k=>k.mode==='wall')
  assert(band.length > 40,'The crawl did not hold')
})

test('a sprint held from the ground into the wall is the climb, as ever',()=>{
  // Holding shift into the wall is a climb; nothing fires on contact.
  const press = t => ({y:1,run:true})
  const {ticks} = play(5,press)
  const climb = ticks.findIndex(k=>k.mode === 'wall')
  assert(climb > 0,'Never took the wall')
  assert(ticks.slice(climb).every(k=>k.move !== 'wallrun'),'A held sprint fired the run on contact')
})

test('a wall met square on at speed still runs up the face, by the reach',()=>{
  // The scramble — the free run a fast flight brings to a wall square on —
  // is the game's own: the body rides the face with the hands' reach, and
  // when the run gives out the hands take the same face.
  const press = t => ({y:1,jump:true})
  const {ticks} = play(3,press)
  const free = ticks.find(k=>k.ascent && k.hoist != null)
  assert(free,'The square-on flight never ran: '+ticks.map(k=>k.mode).filter((m,i,arr)=>m!==arr[i-1]).join(','))
  assert(free.vy > 8,'The free run did not rise: vy '+free.vy.toFixed(2))
  assert(free.move !== 'wallrun','The free run is not the along-wall run')
})
