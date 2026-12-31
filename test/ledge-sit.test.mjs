// Stopped at a drop the motor says where the deck ends; mid-roof it does not.
import test from 'node:test'
import assert from 'node:assert/strict'
import {createMotor} from '../src/game/motor.js'

const beat=1/60
const shapes=[{tag:'building',x:0,y:-5,z:0,w:900,h:10,d:900},
  {tag:'building',x:0,y:30,z:0,w:12,h:60,d:12,player:true,roof:true,grip:true}]
function walk(ticks){
  const motor=createMotor({shapes});motor.reset([0,60,0],0,0)
  for(let i=1;i<20+ticks+120;i++)motor.step(i*beat,beat,{x:0,y:i>=20&&i<20+ticks?1:0},0,0)
  return motor
}

test('at a roof edge the drop is read, from where her centre stands',()=>{
  const motor=walk(60)
  assert.equal(motor.position.y,60)
  const real=6-Math.abs(motor.position.z)
  assert(Math.abs(motor.action.ledge-real)<.1,'ledge '+motor.action.ledge+' edge '+real)
})

test('in the middle of a roof there is no drop to sit at',()=>{
  assert.equal(walk(10).action.ledge,9)
})
