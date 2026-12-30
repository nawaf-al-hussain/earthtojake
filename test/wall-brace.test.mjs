// Pushing on a face she cannot climb: the motor says so, and she leans on it.
import test from 'node:test'
import assert from 'node:assert/strict'
import {createMotor} from '../src/game/motor.js'
import {brace} from '../src/player/brace.js'
import {figure} from './real-rig.js'

const beat=1/60
const floor={tag:'building',x:0,y:-5,z:0,w:60,h:10,d:60}
const wall=(z,h)=>({tag:'building',x:0,y:h/2,z,w:8,h,d:1.4})
function walk(h){
  const motor=createMotor({shapes:[floor,wall(7,h),wall(-7,h)]})
  motor.reset([0,0,0],0,0)
  let t=0
  return (ticks,y)=>{let held=0;for(let i=0;i<ticks;i++){motor.step(t+=beat,beat,{x:0,y},0,0);if(motor.action.brace)held++}return {held,motor}}
}

test('pushing on a tall face braces, and letting go ends it',()=>{
  const go=walk(6)
  assert(go(240,1).held>60,'braced')
  assert.equal(go(10,0).motor.action.brace,null)
})

test('a waist-high face is not leant on',()=>{
  assert.equal(walk(1)(240,1).held,0)
})

test('both wrists stop a palm short of the face',async()=>{
  const f=await figure(), bones=f.bones, root=f.bone('hip')
  let top=root;while(top.parent)top=top.parent
  const lean=brace(top,bones)
  const action={mode:'ground',velocity:{x:0,y:0,z:0,length:()=>0},clearance:0,brace:null}
  const {Vector3}=await import('three')
  action.velocity=new Vector3()
  for(let i=0;i<60;i++)f.step(action)
  const feet=['foot_l','foot_r'].map(n=>f.at(n).y)
  action.brace=new Vector3(0,0,-1)
  for(let i=0;i<60;i++){f.step(action);lean(f.dt,action,false)}
  for(const n of ['hand_l','hand_r']){const h=f.at(n);assert(Math.abs(.35-h.z-.05)<.02,n+' z '+h.z.toFixed(3))}
  ;['foot_l','foot_r'].forEach((n,i)=>assert(Math.abs(f.at(n).y-feet[i])<.03,n+' stays down'))
})
