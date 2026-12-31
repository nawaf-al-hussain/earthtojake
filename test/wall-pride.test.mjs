// The wall run's pride answers the owner's verdict on the near-square
// draw: a plain run along a wall plays the original crawl, the sprint
// holds her standing out from the brick, and only a very fast arrival
// stands her up without the sprint held. The gate is the exported
// `wallPride` — the same numbers the draw reads — so the contract pins
// the bands, the ease onto the wall and the ease back off it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { wallPride } from '../src/player/acrobat.js'

const close=(a,b)=>Math.abs(a-b)<1e-9
const HZ=60, dt=1/HZ
// One second of a wall run at a given pace: the draw value each tick and
// the gate's own state riding beside it.
function run(seconds,{speed,sprint}){
  let state=0, held=0
  const proud=[]
  for(let i=0;i<Math.round(seconds*HZ);i++){
    const first=i===0
    const step=wallPride(sprint,speed,held,dt,first,state)
    state=step.state; held=first?0:held+dt
    proud.push(step.proud)
  }
  return {proud,state}
}

test('a plain run keeps the original crawl: no pride at the run\'s pace',()=>{
  for(const speed of [4,7.6,8,10,12,13.5]) {
    const {proud,state}=run(1,{speed,sprint:false})
    assert.ok(close(state,0),`the gate stays shut at ${speed} m/s`)
    assert.ok(close(proud.at(-1),0),`the draw is the crawl at ${speed} m/s`)
  }
})

test('the band is the very fast arrivals: 13.5 shuts it, 17.4 and over fill it',()=>{
  for(const speed of [17.4,20,25,30]) {
    const {state}=run(1,{speed,sprint:false})
    assert.ok(close(state,1),`a ${speed} m/s arrival stands her up`)
  }
  assert.ok(close(wallPride(false,13.5,.4,dt,true,0).state,0),'13.5 exactly: still the crawl')
  assert.ok(close(wallPride(false,17.4,.4,dt,true,0).state,1),'17.4 exactly: the sprint\'s own pace')
})

test('the sprint holds her up at any pace the run itself carries',()=>{
  for(const speed of [5,8,12]) {
    const {state}=run(1,{speed,sprint:true})
    assert.ok(close(state,1),`the sprint holds the pride at ${speed} m/s`)
  }
})

test('the run\'s first ticks bring her up, over the wallAge ramp the draw holds',()=>{
  // A sprinting arrival: the gate opens on the first tick, the draw rides
  // the .04-.3 s ramp so she comes onto the wall over the first strides.
  const first=wallPride(true,8,0,dt,true,0)
  assert.ok(close(first.state,1),'the gate is open at once')
  assert.ok(close(first.proud,0),'but the draw starts flat')
  assert.ok(close(wallPride(true,8,.04,dt,false,1).proud,0),'.04 s: still flat')
  assert.ok(close(wallPride(true,8,.17,dt,false,1).proud,.5),'.17 s: half up')
  assert.ok(close(wallPride(true,8,.3,dt,false,1).proud,1),'.3 s: standing on the wall')
})

test('letting go of the sprint settles her back onto the brick, never drops her',()=>{
  const {state}=run(1,{speed:8,sprint:true})
  let current=state
  const decay=[]
  for(let i=0;i<Math.round(.6*HZ);i++){
    const step=wallPride(false,8,.4+dt,dt,false,current)
    assert.ok(step.state<=current+1e-12,'the settle only comes down')
    current=step.state; decay.push(current)
  }
  assert.ok(decay[0]<1,'the ease starts at once, no hold')
  assert.ok(current<.05,`back to the crawl inside .6 s (${current.toFixed(3)})`)
})

test('a very fast arrival eases down the same way when the pace runs out',()=>{
  const {state}=run(.5,{speed:22,sprint:false})
  assert.ok(close(state,1),'stood up by the pace alone')
  let current=state
  for(let i=0;i<Math.round(.6*HZ);i++){
    const step=wallPride(false,8,.4+dt,dt,false,current)
    current=step.state
  }
  assert.ok(current<.05,'the pace gone, the crawl returns')
})
