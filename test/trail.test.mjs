// Walking close beside a wall, the near hand trails along it.
import test from 'node:test'
import assert from 'node:assert/strict'
import {createMotor} from '../src/game/motor.js'
import {trail} from '../src/player/trail.js'
import {own,W} from '../scripts/posebook/rig.mjs'

const beat=1/60
const floor={tag:'building',x:0,y:-5,z:0,w:200,h:10,d:200}
const wall={tag:'building',x:3,y:5,z:0,w:2,h:10,d:160}   // its face at x 2

async function stroll(x,input={y:1,walk:true},shapes=[floor,wall]){
  const motor=createMotor({shapes}); motor.reset([x,0,40],Math.PI,0)
  const m=await own(false)
  let top=m.bones[0]; while(top.parent)top=top.parent
  const along=trail(top,m.bones)
  let t=0, first=true, drawn=0
  const gaps=[]
  for(let i=0;i<150;i++){
    motor.step(t+=beat,beat,input,0,0)
    const p=motor.position, action=motor.action
    m.frame({x:p.x,y:p.y,z:p.z,yaw:motor.yaw,pace:motor.runSpeed,action},t,beat,first)
    first=false
    if(along(beat,action,motor.runSpeed,false))drawn++
    if(i>90)gaps.push(2-Math.max(W(m.bones,'hand_l').x,W(m.bones,'hand_r').x))
  }
  return {drawn,gaps}
}

test('beside a wall one hand rests a palm off it and never goes through',async()=>{
  for(const x of [1.45,1.55]){
    const {gaps}=await stroll(x)
    for(const g of gaps)assert(g>0 && g<.14,x+': '+g.toFixed(3))
  }
})
test('no trailing in the open, at a sprint, or standing',async()=>{
  assert.equal((await stroll(.5)).drawn,0)
  assert.equal((await stroll(1.45,{y:1})).drawn,0,'running')
  assert.equal((await stroll(1.45,{})).drawn,0)
})
