// A sprint into a wall: palms to the face, feet short of it, then away.
import test from 'node:test'
import assert from 'node:assert/strict'
import {createMotor} from '../src/game/motor.js'
import {slam} from '../src/player/slam.js'
import {own,W} from '../scripts/posebook/rig.mjs'

const beat=1/60
const floor={tag:'building',x:0,y:-5,z:0,w:200,h:10,d:200}
const tower={tag:'building',grip:true,x:0,y:10,z:-30,w:80,h:20,d:4}

async function into(input){
  const motor=createMotor({shapes:[floor,tower]}); motor.reset([0,0,0],Math.PI,0)
  const m=await own(false)
  let top=m.bones[0]; while(top.parent)top=top.parent
  const smack=slam(top,m.bones)
  let t=0, first=true
  const hit=[]
  for(let i=0;i<300;i++){
    motor.step(t+=beat,beat,input,0,0)
    const p=motor.position, action=motor.action
    m.frame({x:p.x,y:p.y,z:p.z,yaw:motor.yaw,pace:motor.runSpeed,action},t,beat,first)
    first=false
    if(smack(beat,action,motor.runSpeed,false))
      hit.push(Object.fromEntries(['hand_l','hand_r','ball_l','ball_r'].map(n=>[n,W(m.bones,n).z])))
  }
  return hit
}

test('a sprint into a wall lands both hands on it, feet short of the face',async()=>{
  const hit=await into({y:1,run:true})
  assert(hit.length>12 && hit.length<20,'once, briefly: '+hit.length)
  // The face is at z -28 and she comes from the positive side of it.
  for(const f of hit.slice(2,7)){
    for(const n of ['hand_l','hand_r'])assert(f[n]>-28 && f[n]<-27.85,n+' '+f[n].toFixed(2))
    for(const n of ['ball_l','ball_r'])assert(f[n]>-28,n+' '+f[n].toFixed(2))
  }
})
test('walking into a wall is no slam',async()=>{
  assert.equal((await into({y:1})).length,0)
})

test('against a car or a rail the palms come down on top, not on the air over it',async()=>{
  for(const top of [1,1.1]){
    const low={tag:'building',x:0,y:top/2,z:-28,w:8,h:top,d:.4}
    const motor=createMotor({shapes:[floor,low]}); motor.reset([0,0,0],Math.PI,0)
    const m=await own(false)
    let body=m.bones[0]; while(body.parent)body=body.parent
    const smack=slam(body,m.bones)
    let t=0, first=true, n=0
    for(let i=0;i<200;i++){
      motor.step(t+=beat,beat,{y:1,run:true},0,0)
      const p=motor.position, action=motor.action
      m.frame({x:p.x,y:p.y,z:p.z,yaw:motor.yaw,pace:motor.runSpeed,action},t,beat,first)
      first=false
      if(!smack(beat,action,motor.runSpeed,false) || ++n<3 || n>7)continue
      for(const hand of ['hand_l','hand_r']){
        const y=W(m.bones,hand).y
        assert(y>top-.02 && y<top+.1,hand+' '+y.toFixed(2)+' on '+top)
      }
    }
    assert(n>7,'hit it')
  }
})
