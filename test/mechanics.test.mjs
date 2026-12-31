// Wall-to-wall kicks and the slingshot, on the real motor.
import test from 'node:test'
import assert from 'node:assert/strict'
import {createMotor} from '../src/game/motor.js'

const ground={tag:'building',x:0,y:-1,z:0,w:300,h:2,d:300}
const face=z=>({tag:'building',grip:true,x:0,y:40,z,w:40,h:80,d:10})

test('kick after kick climbs between two facing walls',()=>{
  const m=createMotor({shapes:[ground,face(-5),face(9)]}); m.reset([0,0,2],Math.PI,0)
  let t=0, on=0, kicks=0; const caught=[]
  for(let i=0;i<600;i++){
    on=m.action.mode==='wall' ? on+1 : 0
    const kick=on===20 && kicks<3
    if(on===1) caught.push([Math.sign(m.position.z-2),m.position.y])
    if(kick)kicks++
    m.step(t+=1/60,1/60,{x:0,y:kicks?0:1,run:!kicks,jump:kick,jumpPressed:kick,jumpDown:kick},0,0)
  }
  assert(kicks===3 && caught.length>=4,`kicks ${kicks}, caught ${caught.length}`)
  for(let i=1;i<4;i++){
    assert(caught[i][0]!==caught[i-1][0],'the other wall each time')
    assert(caught[i][1]>caught[i-1][1]+3,'and higher')
  }
})

function leap(wait){
  const roof={tag:'building',x:0,y:5,z:0,w:60,h:10,d:60,roof:true}
  const m=createMotor({shapes:[ground,roof]}); m.reset([0,10,0],0,0)
  let t=0, rise=0, far=0, launched=false
  const step=input=>m.step(t+=1/60,1/60,{x:0,y:0,...input},0,0)
  for(let i=0;i<30;i++)step({})
  for(let i=0;i<wait*60;i++)step({run:true})
  step({run:true,jump:true,jumpPressed:true,jumpDown:true})
  for(let i=0;i<60;i++){step({run:true}); rise=Math.max(rise,m.position.y-10); far=Math.hypot(m.position.x,m.position.z); launched ||= m.action.move==='launch'}
  return {rise,far,launched}
}

test('a full wind-up slings her far; a quick jump is just a jump',()=>{
  const quick=leap(.3), full=leap(1.8)
  assert(!quick.launched,'quick')
  assert(full.launched && full.rise>quick.rise+4 && full.far>quick.far+20,JSON.stringify({quick,full}))
})

test('a wound-up slingshot holds two lines, and drops them on release',()=>{
  const roof={tag:'building',x:0,y:5,z:0,w:60,h:10,d:60,roof:true}
  const m=createMotor({shapes:[ground,roof]}); m.reset([0,10,0],0,0)
  let t=0
  const step=input=>m.step(t+=1/60,1/60,{x:0,y:0,...input},0,0)
  for(let i=0;i<30;i++)step({})
  assert.equal(m.action.sling,null)
  for(let i=0;i<90;i++)step({run:true})
  const [left,right]=m.action.sling.at
  assert(m.action.sling.pull>.8 && left.distanceTo(right)>8)
  step({run:true,jump:true,jumpPressed:true,jumpDown:true})
  for(let i=0;i<5;i++)step({run:true})
  assert.equal(m.action.sling,null)
})
