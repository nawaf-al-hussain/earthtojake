// The run follows a face that bends: a curved bay is ridden round instead
// of run straight off its edge, the yaw and the wall's own normal turning
// with it. A straight face is run exactly straight, as ever, and a square
// corner still ends the run — nothing wraps what won't bend.
import test from 'node:test'
import assert from 'node:assert/strict'
import {createMotor} from '../src/game/motor.js'

const beat = 1/60
const ground = {tag:'building',x:0,y:-1,z:-200,w:600,h:2,d:800}
const tower = (x,z,w,d,h) => ({tag:'building',grip:true,x,y:h/2,z,w,h,d})
const bay = (x,z,r,h) => ({tag:'building',grip:true,x,y:h/2,z,r,h})

// The west face of the tower stands at x = -8 and runs from z = 50 down to
// z = 0, where the bay — a cylinder of its own radius tangent to that same
// plane at (−8, 0) — takes the wall over and bends it away east.
const shapes = [ground,tower(0,25,16,50,40),bay(2,0,10,40)]

function play(seconds,shapes,start,yaw,input) {
  const motor = createMotor({shapes})
  motor.reset(start,yaw,0)
  const a = motor.action
  const ticks = []
  for (let i = 1; i <= Math.round(seconds/beat); i++) {
    const ask = typeof input==='function' ? input(i*beat,motor) : input
    motor.step(i*beat,beat,ask,0,0)
    ticks.push({t:i*beat,mode:a.mode,move:a.move,runWall:a.runWall?{x:a.runWall.x,z:a.runWall.z}:null,
      vx:motor.velocity.x,vz:motor.velocity.z,vy:motor.velocity.y,
      x:motor.position.x,z:motor.position.z,y:motor.position.y})
  }
  return {motor,ticks}
}

const dir = k => Math.atan2(k.vx,k.vz)
const turn = (a,b) => Math.abs(Math.atan2(Math.sin(b-a),Math.cos(b-a)))

function run(ticks) {
  const first = ticks.findIndex(k=>k.move==='wallrun' && k.runWall)
  const last = ticks.map(k=>k.move==='wallrun').lastIndexOf(true)
  return {first,last,ticks}
}

test('a run rides a curved bay round instead of running off its edge',()=>{
  // Sprint at a glance along the west face, the stick held with the
  // travel as a runner holds it: the stride takes the wall, the face
  // hands her to the bay at z = 0, and the run turns with it — the travel
  // swinging well past a corner's worth while the wall holds.
  const withTravel = (t,m)=>{
    if (!m.action.runWall) return {x:.33,y:1,run:true}
    const s=Math.hypot(m.velocity.x,m.velocity.z)||1
    return {x:m.velocity.x/s,y:-m.velocity.z/s,run:true}
  }
  const {ticks} = play(4.2,shapes,[-11,0,20],Math.atan2(.33,-.94),withTravel)
  const {first,last} = run(ticks)
  assert(first > 0,'Never took the wall: '+ticks.map(k=>k.mode).filter((m,i,arr)=>m!==arr[i-1]).join(','))
  const span = ticks.slice(first,last+1)
  assert(span.length > 90,'The run gave out too soon: '+span.length+' ticks')
  const began = dir(span[10])
  const ended = dir(span[span.length-1])
  assert(turn(began,ended) > 1,'The bay did not turn her: '+turn(began,ended).toFixed(2)+' rad')
  // The wall's own normal turned with the face, not just the travel.
  const n0 = span[10].runWall, n1 = span[span.length-1].runWall
  const nTurn = Math.acos(Math.max(-1,Math.min(1,n0.x*n1.x+n0.z*n1.z)))
  assert(nTurn > .6,'The run wall never bent: '+nTurn.toFixed(2)+' rad')
  // She stayed hers own reach off the brick while it turned — hugged, not
  // flung — and never sank into the street (the stride itself starts at it).
  assert(span.every(k=>k.y > -.2),'The run sank into the street: y '+Math.min(...span.map(k=>k.y)).toFixed(2))
  // The bend is followed only so far: past a right angle the run would be
  // carrying her back the way she came, so it lets go inside the turn —
  // and the travel never runs backwards along the wall.
  assert(turn(began,ended) < 1.75,'The bay wrapped the run: '+turn(began,ended).toFixed(2)+' rad')
  const bx=Math.sin(began), bz=Math.cos(began)
  for (const k of span) assert(k.vx*bx+k.vz*bz > -.5,
    'The run carried her backwards at t='+k.t.toFixed(2))
})

test('a straight face is run exactly straight, as it always was',()=>{
  const flat = [ground,tower(0,0,16,120,40)]
  const sprint = {x:.33,y:1,run:true}
  const {ticks} = play(3,flat,[-11,0,40],Math.atan2(.33,-.94),sprint)
  const {first,last} = run(ticks)
  assert(first > 0,'Never took the wall')
  const span = ticks.slice(first,last+1)
  assert(span.length > 60,'The run gave out too soon: '+span.length+' ticks')
  const began = dir(span[5])
  for (const k of span.slice(5)) assert(turn(began,dir(k)) < .02,
    'A straight face drifted: '+turn(began,dir(k)).toFixed(3)+' rad at t='+k.t.toFixed(2))
})

test('a square corner still ends the run — nothing wraps what will not bend',()=>{
  // The same west face, ending at a perpendicular wall that stands across
  // it: the run holds its line to the end and lets go there — it does not
  // swing round onto the standing face.
  const corner = [ground,tower(0,25,16,50,40),tower(0,-4,40,8,40)]
  const sprint = {x:.33,y:1,run:true}
  const {ticks} = play(4.2,corner,[-11,0,20],Math.atan2(.33,-.94),sprint)
  const {first,last} = run(ticks)
  assert(first > 0,'Never took the wall')
  const span = ticks.slice(first,last+1)
  assert(span.length > 30,'The run never held the straight face')
  const began = dir(span[5])
  for (const k of span) assert(turn(began,dir(k)) < .35,
    'A square corner wrapped: '+turn(began,dir(k)).toFixed(2)+' rad at t='+k.t.toFixed(2))
  assert(ticks[last+1] && ticks[last+1].move !== 'wallrun','The run outstayed the corner')
  assert(span[span.length-1].z > -1.6,'The run carried her into the standing wall')
})

test('a shallow pier or a seam between towers never steers a run off the flat face',()=>{
  const face = -112
  const wide = (x,w,set=0) => ({tag:'building',grip:true,x,y:30,z:-120-set,w,h:60,d:16})
  const pier = x => ({tag:'building',grip:true,x,y:30,z:face+.1-1,w:1,h:60,d:2})
  const metres = (shapes,x0,back) => {
    const motor = createMotor({shapes:[ground,...shapes]})
    motor.reset([x0,0,face+.4+back],Math.PI/2,0)
    const stick = {x:Math.cos(Math.PI/6),y:Math.sin(Math.PI/6),run:true}
    let from = null, far = 0
    for (let i=1;i<=260;i++) {
      motor.step(i*beat,beat,stick,0,0)
      if (motor.action.move==='wallrun') { from ??= motor.position.x; far = motor.position.x-from }
      else if (from!==null) break
    }
    return far
  }
  let piered = 0, cases = 0
  for (const x0 of [-40,-37.3]) for (const back of [2,3.5,5,7]) {
    const plain = metres([wide(0,160)],x0,back)
    const seam = metres([wide(-20,40),wide(20,40,.1)],x0,back)
    assert.ok(plain > 20,`the plain face ran ${plain.toFixed(1)} m`)
    assert.ok(seam > plain*.9,`the seam cut the run to ${seam.toFixed(1)} of ${plain.toFixed(1)} m`)
    const piers = [wide(0,160),...Array.from({length:12},(_,i)=>pier(-34+i*6))]
    piered += metres(piers,x0,back)
    cases++
  }
  // The piers themselves end a run early: 3 m is what the flat gate gives.
  assert.ok(piered/cases > 2.5,`piers cut the runs to ${(piered/cases).toFixed(1)} m`)
})
