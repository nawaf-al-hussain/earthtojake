// A sprint into a waist-high box meets it without putting a limb through it,
// measured on the real rig at the joints.
import test from 'node:test'
import assert from 'node:assert/strict'
import {createMotor} from '../src/game/motor.js'
import {own,W} from '../scripts/posebook/rig.mjs'

const H=1.2, D=1.4, dt=1/60
const floor={tag:'building',x:0,y:-5,z:0,w:60,h:10,d:60}
const box=z=>({tag:'prop',x:0,y:H/2,z,w:8,h:H,d:D,player:true,roof:true,grip:true})
const limbs=['lowerleg','foot','ball','hand'].flatMap(n=>[n+'_l',n+'_r'])

async function deepest(run,frames){
  const motor=createMotor({shapes:[floor,box(7),box(-7)]})
  motor.reset([0,0,0],0,0)
  const m=await own(false), seen=[]
  let t=0, first=true
  for(let i=0;i<300 && seen.length<frames;i++){
    motor.step(t+=dt,dt,{x:0,y:i<20?0:1,run:run&&i>=20},0,0)
    const p=motor.position, action=motor.action
    m.frame({x:p.x,y:p.y,z:p.z,yaw:motor.yaw,pace:motor.runSpeed,action},t,dt,first)
    first=false
    if(action.mode!=='vault' && !seen.length)continue
    let deep=0
    for(const n of limbs){
      const w=W(m.bones,n)
      deep=Math.max(deep,Math.min(D/2-Math.abs(Math.abs(w.z)-7),H-w.y))
    }
    seen.push(deep)
  }
  assert.equal(seen.length,frames,'vaulted')
  return seen
}
const clear=(seen,most)=>seen.forEach((deep,i)=>assert(deep<most,'frame '+i+': '+deep.toFixed(3)+' m inside'))

test('a running vault keeps her limbs out of the box, going on and coming off',async()=>{
  clear(await deepest(true,23),.02)
})

test('a vault without a sprint folds the inside leg over the top',async()=>{
  clear(await deepest(false,23),.02)
})
