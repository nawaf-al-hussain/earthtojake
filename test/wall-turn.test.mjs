// The crawl's turn answers the owner's verdict on the strafed climb: a
// press along the facade while the climb carries her turns the body round
// the hips so the pose reads where it is going — the hands leading over
// the feet, the palms and soles keeping the brick. The gate is the
// exported `wallTurn` — the same numbers the wall branch reads — so the
// contract pins the diagonal the two paces make, the climb's own floor,
// the lip's square face, and the ease that never jumps.
import test from 'node:test'
import assert from 'node:assert/strict'
import { wallTurn } from '../src/player/acrobat.js'

const close=(a,b)=>Math.abs(a-b)<1e-9
const mix=(a,b,t)=>a+(b-a)*t
const HZ=60, dt=1/HZ
const DEG=180/Math.PI
// One strafed climb at a given pace: the turn's state each tick. The
// lateral and vertical paces may be functions of age.
function climb(seconds,{vx=6,vy=7.8,lip=false}={}){
  let state=0
  const seen=[]
  for(let i=0;i<Math.round(seconds*HZ);i++){
    const x=typeof vx==='function'?vx(i*dt):vx
    const y=typeof vy==='function'?vy(i*dt):vy
    state=wallTurn(lip,x,y,dt,i===0,state)
    seen.push(state)
  }
  return seen
}

test('a straight climb keeps the face square',()=>{
  assert.ok(close(wallTurn(false,0,7.8,dt,true,0),0),'no lateral press: no turn')
  assert.ok(close(wallTurn(false,0,.2,dt,true,0),0),'a still cling: square')
  const seen=climb(1,{vx:0})
  assert.ok(seen.every(s=>close(s,0)),'no tick of a straight climb turns her')
})

test('the turn is the diagonal the two paces make',()=>{
  // The crawl's steady 7.8 against the facade press's own 6 m/s.
  const eager=Math.atan2(-6,7.8)
  assert.ok(close(wallTurn(false,6,7.8,dt,true,0),eager),
    `a full press at the climb turns ${(-eager*DEG).toFixed(1)}° toward the travel`)
  assert.ok(eager<0,'a press along +x turns the head toward +x')
})

test('the mirror press mirrors the turn',()=>{
  assert.ok(close(wallTurn(false,-6,7.8,dt,true,0),-wallTurn(false,6,7.8,dt,true,0)),
    'the two facades are the same swing in opposite signs')
})

test('the faster the rise, the shallower the swing',()=>{
  const plain=wallTurn(false,6,7.8,dt,true,0)
  const sprint=wallTurn(false,6,11.5,dt,true,0)
  assert.ok(Math.abs(sprint)<Math.abs(plain),'the sprint climb\'s 11.5 flattens the diagonal')
  assert.ok(close(sprint,Math.atan2(-6,11.5)),'the sprint climb rides its own diagonal')
})

test('the climb\'s own floor caps the turn on a near-still drift',()=>{
  // The cling's eased drift can carry v.x with almost no rise: the body
  // swings far round, but never past the crawl's own reach.
  const capped=wallTurn(false,6,.2,dt,true,0)
  assert.ok(close(capped,Math.atan2(-6,1.2)),`the floor holds the cap at ${(-capped*DEG).toFixed(1)}°`)
  assert.ok(Math.abs(capped)<Math.PI/2,'never past square-on to the facade')
})

test('a cresting lip keeps her square for the mantle',()=>{
  assert.ok(close(wallTurn(true,6,7.8,dt,true,0),0),'the lip holds the face whatever the press')
  const seen=climb(.5,{lip:true})
  assert.ok(seen.every(s=>close(s,0)),'a lip held through the press never turns her')
})

test('a fresh catch starts where the travel already points',()=>{
  const first=wallTurn(false,6,7.8,dt,true,0)
  assert.ok(close(first,Math.atan2(-6,7.8)),'the first tick is the eager read')
})

test('the ease never jumps: the turn settles inside a breath',()=>{
  const eager=Math.atan2(-6,7.8)
  // Square for the first tick, then the press arrives: the state eases.
  const seen=climb(.6,{vx:i=>i===0?0:6})
  assert.ok(close(seen[0],0),'starts square')
  const step=1-Math.exp(-dt*8)
  for(let i=1;i<seen.length;i++){
    assert.ok(seen[i]<=seen[i-1]+1e-12,'the turn only grows toward the travel')
    assert.ok(close(seen[i],mix(seen[i-1],eager,step)),`tick ${i} takes exactly its exponential share`)
  }
  assert.ok(Math.abs(seen.at(-1)-eager)<.02,`settled inside .6 s (off by ${Math.abs(seen.at(-1)-eager).toFixed(4)})`)
})

test('letting go of the press settles her back square, never snaps her',()=>{
  let current=climb(.5).at(-1)
  const eager=Math.atan2(-6,7.8)
  assert.ok(close(current,eager))
  for(let i=0;i<Math.round(.6*HZ);i++){
    const next=wallTurn(false,0,7.8,dt,false,current)
    assert.ok(Math.abs(next)<=Math.abs(current)+1e-12,'the settle only comes back')
    current=next
  }
  assert.ok(Math.abs(current)<.02,`back to the face inside .6 s (${current.toFixed(4)})`)
})

