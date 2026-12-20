import test from 'node:test'
import assert from 'node:assert/strict'
import {createMotor} from '../src/game/motor.js'
import {terrain} from '../src/world/downtown/park/terrain.js'
import {ground} from '../src/world/downtown/park/ground.js'
import {lake,isle,cuts,west,north,deck,road} from '../src/world/downtown/park/plan.js'
import {afloat,tide,bed,pool} from '../src/world/downtown/park/basin.js'

// The park's solids, gathered as the world would.
const solids=[]
{
  const add=(x,y,z,w,h,d,yaw=0,o={})=>solids.push({x:west+x,y:deck+y,z:north+z,w,h,d,yaw,grip:true,roof:true,camera:true,player:true,...o})
  const none=()=>{}
  const site={solid:add,disc:(x,z,r,h,o)=>add(x,h/2,z,2*r,h,2*r,0,{...o,r}),view:none,paint:none,light:none}
  const park={list:[],at:()=>site}
  terrain(park)
  ground(park)
}
const pond={level:deck+tide,floor:deck+pool-.2,at:(x,z)=>afloat(x-west,z-north)}
const ctx={shapes:solids,crossing:true,waterAt:()=>false,pond,edges:[['x',-4e3,1],['x',4e3,-1],['z',-4e3,1],['z',4e3,-1]]}
const inside=(b,x,z)=>{
  const u=x-b.x,v=z-b.z,c=Math.cos(b.yaw),s=Math.sin(b.yaw)
  return b.r?Math.hypot(u,v)<=b.r:Math.abs(u*c-v*s)<=b.w/2&&Math.abs(u*s+v*c)<=b.d/2
}
const over=([a,b],x)=>x>a&&x<b

function play(at,heading,seconds,hands){
  const motor=createMotor(ctx),modes=new Set()
  motor.reset([west+at[0],deck+at[1],north+at[2]],heading)
  let low=Infinity
  for(let i=0;i<seconds*60;i++){
    motor.step(i/60,1/60,{x:0,y:0,run:false,walk:false,grip:false,jump:false,dive:false,...hands(i/60)},heading+Math.PI,0)
    modes.add(motor.action.mode)
    low=Math.min(low,motor.position.y-deck)
  }
  return {motor,modes,low,z:motor.position.z-north,y:motor.position.y-deck}
}

test('the lake has a bed under all of its water, the lawn all round it and the streets as they were',()=>{
  for(let x=48.13;x<178;x+=.5)for(let z=103.17;z<198;z+=.5){
    const here=solids.filter(b=>!b.slope&&b.y-deck-b.h/2<-.01&&inside(b,west+x,north+z))
    const top=Math.max(...here.map(b=>b.y+b.h/2-deck))
    const kerb=here.some(b=>b.tag==='pier')
    assert.ok(here.length,`nothing to stand on at ${x}, ${z}`)
    if(afloat(x,z)&&!kerb)assert.ok(top<=bed+1e-6,`water over ground at ${top.toFixed(2)} at ${x}, ${z}`)
    else assert.ok(top>=-1e-6,`a hole in the lawn at ${x}, ${z}`)
    if(cuts.x.some(c=>over(c,x))||cuts.z.some(c=>over(c,z)))
      for(const b of here)assert.ok(b.y-b.h/2-deck>=-.8-1e-6,`something hangs into the street at ${x}, ${z}`)
  }
})

test('a walker goes in over the kerb, swims across and climbs out',()=>{
  const r=play([90,0,104],0,24,()=>({y:1,run:true}))
  assert.ok(r.modes.has('swim')&&r.modes.has('vault'),[...r.modes].join())
  assert.ok(r.z>lake.z+lake.rz,'still at '+r.z.toFixed(0))
  assert.ok(Math.abs(r.y)<.1,'not on the lawn: '+r.y)
})

test('a dive ends in the water and the bed holds, over a street too',()=>{
  for(const [x,z] of [[95,165],[100,138]]){
    const r=play([x,50,z],0,6,()=>({dive:true}))
    assert.equal(r.motor.action.mode,'swim')
    assert.ok(r.motor.action.splash>20,'splash '+r.motor.action.splash+' at '+x)
    assert.ok(r.low>=pool-.01,'through the bed: '+r.low)
  }
})

test('the island stands out of the water and the street below stays dry',()=>{
  const up=play([isle.x,3,isle.z],0,2,()=>({}))
  assert.ok(Math.abs(up.y-.5)<.01&&up.motor.action.mode==='ground')
  const r=play([100,road,138],Math.PI/2,4,t=>({y:1,run:true,jump:t%1<.1,jumpDown:t%1<.02}))
  assert.ok(!r.modes.has('swim')&&r.motor.action.water==null)
})
