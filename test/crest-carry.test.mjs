// Topping out of a climb: a held sprint runs on over the lip, a plain climb
// stops on it, and a shallow roof is never overrun.
import test from 'node:test'
import assert from 'node:assert/strict'
import {createMotor} from '../src/game/motor.js'

const TOP=12, dt=1/60
const street={tag:'building',x:0,y:-1,z:-200,w:600,h:2,d:800}
const tower=depth=>({tag:'building',grip:true,roof:true,x:0,y:TOP/2,z:-112-depth/2,w:60,h:TOP,d:depth})

function topOut(run,depth=16){
  const motor=createMotor({shapes:[street,tower(depth)]})
  motor.reset([0,0,-100],Math.PI,0)
  let t=0, vaulted=false
  for(let i=0;i<900;i++){
    motor.step(t+=dt,dt,{y:1,run},0,0)
    if(motor.action.mode==='vault')vaulted=true
    else if(vaulted)return {mode:motor.action.mode,pace:motor.runSpeed,y:motor.position.y}
  }
  assert.fail('never topped out')
}

test('a sprint up a face keeps running over the top',()=>{
  const out=topOut(true)
  assert.equal(out.mode,'ground')
  assert.ok(out.pace>=8.5,'carried '+out.pace.toFixed(2))
})

test('the plain climb still stops on the roof',()=>{
  const out=topOut(false)
  assert.equal(out.mode,'ground')
  assert.ok(out.pace<1,'stood '+out.pace.toFixed(2))
})

test('a sprint onto a shallow roof does not carry her off the far side',()=>{
  const out=topOut(true,3)
  assert.equal(out.mode,'ground')
  assert.ok(out.pace<1,'stood '+out.pace.toFixed(2))
  assert.ok(Math.abs(out.y-TOP)<.05,'on the roof')
})
