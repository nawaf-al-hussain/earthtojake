// Gliding: hold the glide key in free flight and the fall settles to a slow
// sink, with the swing button, a dive or an empty tank all taking it away.
import test from 'node:test'
import assert from 'node:assert/strict'
import {createMotor} from '../src/game/motor.js'

const edges=[['x',-4e3,1],['x',4e3,-1],['z',-4e3,1],['z',4e3,-1]]
const idle={x:0,y:0,run:false,walk:false,grip:false,jump:false,jumpDown:false,dive:false,glide:false}

// A fall from high in open air, `seconds` long, with the inputs `at(t)` asks for.
function fall(seconds,at,velocity=[0,-5,22]) {
  const motor=createMotor({shapes:[],edges})
  motor.reset([0,500,0],0)
  motor.velocity.set(...velocity)
  const trace=[]
  for (let i=0;i<seconds*60;i++) {
    motor.step(i/60,1/60,{...idle,...at(i/60)},0,0)
    trace.push({t:(i+1)/60,y:motor.position.y,vy:motor.velocity.y,
      run:Math.hypot(motor.velocity.x,motor.velocity.z),gliding:motor.action.gliding,glide:motor.action.glide,
      yaw:Math.atan2(motor.velocity.x,motor.velocity.z)})
    for (const n of [...motor.position.toArray(),...motor.velocity.toArray()]) assert.ok(Number.isFinite(n),'lost at tick '+i)
  }
  return trace
}
const at=(trace,t)=>trace.find(r=>r.t>=t-1e-9)

test('holding glide caps the sink rate where a plain fall keeps speeding up',()=>{
  const free=fall(3,()=>({})), glide=fall(3,()=>({glide:true}))
  assert.ok(at(free,3).vy < -50,'a plain fall should be well past 50 m/s down')
  assert.ok(at(glide,3).vy > -9.5,'the glide should sink no faster than its cap')
  assert.ok(at(glide,3).y > at(free,3).y+60,'the glide should stay far above the plain fall')
  assert.equal(at(glide,3).gliding,true)
})

test('a glide entered in a fast fall flares out of it and keeps the forward speed',()=>{
  const glide=fall(2.5,()=>({glide:true}),[0,-55,18])
  assert.ok(at(glide,2).vy > -9.5,'the dive should have been flared down to the sink rate')
  assert.ok(at(glide,2).run > 25,'the speed shed from the fall should come out as forward speed')
  assert.ok(at(glide,2).run <= 35.5,'forward speed should stay inside the swing chain\'s usual pace')
})

test('the stick bends a glide faster than it bends a plain fall',()=>{
  const free=fall(1,()=>({x:1}),[0,-5,25]), glide=fall(1,()=>({x:1,glide:true}),[0,-5,25])
  assert.ok(at(glide,1).yaw > at(free,1).yaw*1.5,'the glide should turn noticeably harder')
})

test('the glide tank runs dry, then the fall resumes',()=>{
  const glide=fall(9,()=>({glide:true}))
  assert.equal(at(glide,3).gliding,true)
  assert.ok(at(glide,3).glide < at(glide,1).glide,'the tank should drain while gliding')
  assert.equal(at(glide,7).gliding,false,'with the tank empty the wing should close')
  assert.ok(at(glide,9).vy < -30,'and the body should fall again')
})

test('the swing button and a dive both take priority over the glide',()=>{
  assert.equal(at(fall(1,()=>({glide:true,grip:true})),1).gliding,false)
  assert.equal(at(fall(1,()=>({glide:true,dive:true})),1).gliding,false)
})

test('letting go of glide stops gliding at once, and no glide is asked of a body at rest',()=>{
  const part=fall(2,t=>({glide:t<1}))
  assert.equal(at(part,.9).gliding,true)
  assert.equal(at(part,1.2).gliding,false)
  assert.ok(at(part,2).vy < at(part,1.2).vy,'the fall should speed up again')
  // Standing on a slab with the key held: the wing stays shut.
  const slab={x:0,y:-1,z:0,w:40,h:2,d:40,tag:'building',grip:true,roof:true,camera:true,player:true}
  const motor=createMotor({shapes:[slab],edges})
  motor.reset([0,0,0],0)
  for (let i=0;i<60;i++) motor.step(i/60,1/60,{...idle,glide:true},0,0)
  assert.ok(['ground','land'].includes(motor.action.mode),'should be standing, not '+motor.action.mode)
  assert.equal(motor.action.gliding,false)
})
