// A fast dive that meets a face leads with the head, well past the body.
import test from 'node:test'
import assert from 'node:assert/strict'
import {createMotor} from '../src/game/motor.js'
import {own,W} from '../scripts/posebook/rig.mjs'

test('a fast dive into a face never sinks her head into it',async()=>{
  const motor=createMotor({shapes:[{tag:'building',x:0,y:-1,z:-200,w:900,h:2,d:800},
    {tag:'building',grip:true,roof:true,x:0,y:30,z:-120,w:80,h:60,d:16}]})
  motor.reset([0,26,-96],Math.PI,0); motor.velocity.set(0,-18,-28)
  const m=await own(); let t=0,nearest=Infinity
  for(let i=0;i<70;i++){
    motor.step(t+=1/60,1/60,{x:0,y:1},0,0)
    const p=motor.position
    m.frame({x:p.x,y:p.y,z:p.z,yaw:motor.yaw,pace:motor.runSpeed,action:motor.action,limits:motor.limits},t,1/60,i===0)
    if(p.z<-110) nearest=Math.min(nearest,W(m.bones,'head_end').z+112)
  }
  assert.ok(nearest<Infinity,'the dive never reached the face')
  assert.ok(nearest>.12,`the crown came within ${(nearest*100).toFixed(1)} cm of the face`)
})
