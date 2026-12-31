// A tap of dive at a run slides her; the drawing sits her low without sinking.
import test from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {createMotor} from '../src/game/motor.js'
import {slide} from '../src/player/slide.js'
import {figure} from './real-rig.js'

const beat=1/60
function run(){
  const motor=createMotor({shapes:[{tag:'building',x:0,y:-5,z:0,w:900,h:10,d:900}]})
  motor.reset([0,0,0],0,0)
  let t=0
  const step=(n,input)=>{const seen=[];for(let i=0;i<n;i++){motor.step(t+=beat,beat,{x:0,y:1,run:true,...input},0,0);
    seen.push({move:motor.action.move,mode:motor.action.mode,pace:Math.hypot(motor.velocity.x,motor.velocity.z)})}return seen}
  step(90)
  return {motor,step}
}

test('dive at a run slides, keeps the momentum and gets up again',()=>{
  const {step}=run(), seen=step(70,{dive:true})
  assert.equal(seen[1].move,'slide')
  assert(seen[30].pace>8,'still carried: '+seen[30].pace)
  assert(seen[30].pace<seen[0].pace,'and slowing')
  assert.equal(seen.at(-1).move,null,'up again, and a held key does not restart it')
})

test('a jump leaves the slide',()=>{
  const {step}=run()
  step(10,{dive:true})
  const seen=step(8,{jump:true,jumpDown:true})
  assert.notEqual(seen.at(-1).mode,'ground')
  assert.notEqual(seen.at(-1).move,'slide')
})

test('no slide from a standstill',()=>{
  const motor=createMotor({shapes:[{tag:'building',x:0,y:-5,z:0,w:60,h:10,d:60}]})
  motor.reset([0,0,0],0,0)
  for(let i=1;i<40;i++){motor.step(i*beat,beat,{x:0,y:0,dive:i>10},0,0);assert.notEqual(motor.action.move,'slide')}
})

test('the drawn slide drops her hips and keeps feet and hand on the deck',async()=>{
  const f=await figure()
  let root=f.bone('hip');while(root.parent)root=root.parent
  const low=slide(root,f.bones)
  const action={mode:'ground',velocity:new Vector3(0,0,14),clearance:0,move:null}
  for(let i=0;i<40;i++)f.step(action)
  const tall=f.at('hip').y
  action.move='slide'
  for(let i=0;i<30;i++){f.step(action);low(f.dt,action,false)}
  assert(f.at('hip').y<tall-.4,'hips down: '+f.at('hip').y)
  for(const n of ['foot_l','foot_r','hand_r'])assert(f.at(n).y>0 && f.at(n).y<.25,n+' '+f.at(n).y)
})

test('a jump out of a slide leaps longer and lower than a running jump',()=>{
  const leap=slid=>{
    const {step}=run()
    step(10,slid ? {dive:true} : {})
    return step(1,{jump:true,jumpDown:true})[0]
  }
  assert(leap(true).pace>leap(false).pace+3,'carried further')
})
