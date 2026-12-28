// A run into a waist-high box goes over it without stopping first.
import test from 'node:test'
import assert from 'node:assert/strict'
import {createMotor} from '../src/game/motor.js'

const beat=1/60
const floor={tag:'building',x:0,y:-5,z:0,w:60,h:10,d:60}
const box=(z,h)=>({tag:'prop',x:0,y:h/2,z,w:8,h,d:1.4,player:true,roof:true,grip:true})

function rush(h,run){
  const motor=createMotor({shapes:[floor,box(7,h),box(-7,h)]})
  motor.reset([0,0,0],0,0)
  let t=0, slowest=99, started=false
  for(let i=0;i<180;i++){
    motor.step(t+=beat,beat,{x:0,y:i<20?0:1,run:run&&i>=20},0,0)
    if(motor.action.mode==='vault')return {vaulted:true,slowest}
    if(motor.runSpeed>3)started=true
    if(started)slowest=Math.min(slowest,motor.runSpeed)
  }
  return {vaulted:false,slowest}
}

test('sprinting at a waist-high box vaults it out of the stride',()=>{
  const out=rush(1,true)
  assert(out.vaulted,'vaulted')
  assert(out.slowest>1,'never came to a stop first: '+out.slowest.toFixed(2))
})
