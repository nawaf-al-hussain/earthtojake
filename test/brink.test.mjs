// Standing at a drop: the motor says how near, and she minds it.
import test from 'node:test'
import assert from 'node:assert/strict'
import {createMotor} from '../src/game/motor.js'

const beat=1/60
const roof={tag:'building',x:0,y:-20,z:0,w:40,h:40,d:60}
function walkTo(release,run,shapes=[roof]){
  const motor=createMotor({shapes}); motor.reset([0,0,0],0,0)
  let t=0, go=true
  for(let i=0;i<900;i++){
    if(Math.abs(motor.position.z)>release)go=false
    motor.step(t+=beat,beat,go?{y:1,run}:{},0,0)
  }
  return motor
}

test('stopped short of a drop, the motor gives the distance to it',()=>{
  const motor=walkTo(28,false)
  assert(motor.action.brink>0 && motor.action.brink<=1.3,'brink '+motor.action.brink)
  assert(motor.position.y>-.1,'still on the roof')
})
test('the middle of a roof, walking, and a narrow beam are not a brink',()=>{
  assert.equal(walkTo(10,false).action.brink,0)
  const moving=walkTo(28,false)
  moving.step(100,beat,{y:-1},0,0); moving.step(100+beat,beat,{y:-1},0,0)
  assert.equal(moving.action.brink,0)
  assert.equal(walkTo(10,false,[{...roof,w:.4}]).action.brink,0)
})

test('arriving at a run, her arms wheel and then settle with both feet down',async()=>{
  const {own,W}=await import('../scripts/posebook/rig.mjs')
  const {brink}=await import('../src/player/brink.js')
  const motor=createMotor({shapes:[roof]}); motor.reset([0,0,0],0,0)
  const m=await own(false)
  let top=m.bones[0]; while(top.parent)top=top.parent
  const wary=brink(top,m.bones)
  let t=0, first=true, go=true, since=0, low=9, high=-9
  for(let i=0;i<900 && since<150;i++){
    if(Math.abs(motor.position.z)>26)go=false
    motor.step(t+=beat,beat,go?{y:1,run:true}:{},0,0)
    const p=motor.position, action=motor.action
    m.frame({x:p.x,y:p.y,z:p.z,yaw:motor.yaw,pace:motor.runSpeed,action},t,beat,first)
    first=false
    wary(beat,action,motor.runSpeed,false)
    if(!action.brink && !since)continue
    since++
    const hand=W(m.bones,'hand_l').y
    if(since<60){low=Math.min(low,hand); high=Math.max(high,hand)}
    for(const n of ['foot_l','foot_r']){const y=W(m.bones,n).y; assert(y>.04 && y<.25,n+' '+y.toFixed(2))}
  }
  assert(high-low>.3,'wheeled: '+(high-low).toFixed(2))
})

test('a parapet at the lip is not a brink, a low curb still is',()=>{
  const lip=h=>({tag:'building',x:0,y:h/2,z:-29.85,w:40,h,d:.3})
  for(const h of [.8,1.1,2])assert.equal(walkTo(27.8,false,[roof,lip(h)]).action.brink,0,'h '+h)
  assert(walkTo(27.8,false,[roof,lip(.2)]).action.brink>0)
})
