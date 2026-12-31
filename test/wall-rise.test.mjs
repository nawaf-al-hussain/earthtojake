// The climb's run answers the owner's verdict on the vertical wall: a
// plain traversal keeps the original crawl, the sprint held runs the face
// on the soles, and only a very fast swing arrival stands her out from
// the brick without the sprint. The gate is the exported `wallRise` — the
// same numbers the wall branch reads — so the contract pins the bands,
// the sprint's own moving floor, and the carried pace running out.
import test from 'node:test'
import assert from 'node:assert/strict'
import { wallRise } from '../src/player/acrobat.js'

const close=(a,b)=>Math.abs(a-b)<1e-9
const HZ=60, dt=1/HZ
// One climb at a given pace: the gate's state each tick. The speed may be
// a function of age, so the physics' own decay can drive it.
function climb(seconds,{speed,sprint}){
  let state=0
  const seen=[]
  for(let i=0;i<Math.round(seconds*HZ);i++){
    const v=typeof speed==='function'?speed(i*dt):speed
    state=wallRise(sprint,v,dt,i===0,state)
    seen.push(state)
  }
  return seen
}

test('a plain traversal keeps the crawl: the gate stays shut at the climb\'s own pace',()=>{
  // 6.4 is the low catch, 7.0 the slowest grab's first rise, 7.8 the
  // steady climb, 8.9 the carry a plain run into the brick leaves.
  for(const speed of [6.4,7.0,7.8,8.9]) {
    const seen=climb(1,{speed,sprint:false})
    assert.ok(close(seen.at(-1),0),`the crawl holds at ${speed} m/s`)
    assert.ok(seen.every(s=>close(s,0)),`no tick of a ${speed} m/s climb opens the gate`)
  }
})

test('the band is the very fast arrivals: 9.5 shuts it, 13.5 and over fill it',()=>{
  assert.ok(close(wallRise(false,9.5,dt,true,0),0),'9.5 exactly: still the crawl')
  assert.ok(close(wallRise(false,13.5,dt,true,0),1),'13.5 exactly: the swing\'s own pace')
  assert.ok(close(wallRise(false,14,dt,true,0),1),'the catch\'s cap stands her out')
})

test('the sprint holds the run at any pace the climb itself carries',()=>{
  for(const speed of [4,7.8,12]) {
    const seen=climb(1,{speed,sprint:true})
    assert.ok(close(seen.at(-1),1),`the sprint holds the run at ${speed} m/s`)
  }
})

test('but the run wants her moving: hanging still keeps the crawl',()=>{
  assert.ok(close(wallRise(true,0,dt,true,0),0),'the sprint under a still cling is the crawl')
  assert.ok(wallRise(true,.8,dt,true,0)<.05,'barely moving: the crawl')
  assert.ok(close(wallRise(true,3,dt,true,0),1),'and from 3 m/s up the sprint runs her')
})

test('the swing\'s carried pace runs out: the crawl returns as the climb settles',()=>{
  // The physics' own schedule (parkour.js ascend): the catch carries 14
  // and rise decays to the steady 7.8 with a .85 s constant.
  const rise=age=>7.8+6.2*Math.exp(-1.18*age)
  const seen=climb(3,{speed:rise,sprint:false})
  assert.ok(close(seen[0],1),'a full-pace arrival runs at once')
  assert.ok(seen.at(-1)<.05,'the crawl is back once the carry settles')
  for(let i=1;i<seen.length;i++) assert.ok(seen[i]<=seen[i-1]+1e-12,'the settle only comes down')
})

test('letting go of the sprint settles her back onto the wall, never drops her',()=>{
  const seen=climb(1,{speed:7.8,sprint:true})
  let current=seen.at(-1)
  assert.ok(close(current,1))
  for(let i=0;i<Math.round(.6*HZ);i++){
    const next=wallRise(false,7.8,dt,false,current)
    assert.ok(next<=current+1e-12,'the settle only comes down')
    current=next
  }
  assert.ok(current<.05,`back to the crawl inside .6 s (${current.toFixed(3)})`)
})
