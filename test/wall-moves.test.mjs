// A jump out of a brace kicks away from the face; a wall at her back is felt.
import test from 'node:test'
import assert from 'node:assert/strict'
import {createMotor} from '../src/game/motor.js'

const beat=1/60
const floor={tag:'building',x:0,y:-5,z:0,w:60,h:10,d:60}
const wall=z=>({tag:'building',x:0,y:3,z,w:8,h:6,d:1.4})
function rig(){
  const motor=createMotor({shapes:[floor,wall(7),wall(-7)]})
  motor.reset([0,0,0],0,0)
  let t=0
  return {motor,run:(n,input)=>{for(let i=0;i<n;i++)motor.step(t+=beat,beat,{x:0,y:0,...input},0,0)}}
}

test('a jump from the brace goes back off the wall, and the kick ends on landing',()=>{
  const {motor,run}=rig()
  run(240,{y:1})
  assert(motor.action.brace,'braced first')
  const face=Math.sign(motor.position.z), from=Math.abs(motor.position.z)
  run(1,{y:1,jump:true,jumpDown:true})
  assert.equal(motor.action.kick,0)
  // Still holding into the wall: the kick carries her off it regardless.
  run(20,{y:1})
  assert(Math.abs(motor.position.z)<from-2 && Math.sign(motor.velocity.z)===-face,'thrown off the face')
  run(400,{})
  assert.equal(motor.action.kick,null)
})

test('a short tap away from a wall leaves it at her back, and walking off loses it',()=>{
  const {motor,run}=rig()
  run(300,{y:1,walk:true})
  run(10,{y:-1,walk:true})
  run(90,{})
  assert(motor.action.back<.99,'back '+motor.action.back)
  run(60,{y:-1})
  assert.equal(motor.action.back,9)
})
