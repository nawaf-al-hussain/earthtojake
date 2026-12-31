// Jump as a sprinted climb tops out carries on over the roof. Without the
// sprint or the stick into the wall it is still the kick off the face.
import test from 'node:test'
import assert from 'node:assert/strict'
import {createMotor} from '../src/game/motor.js'

const dt=1/60
const floor={tag:'building',x:0,y:-5,z:0,w:80,h:10,d:80}
const tower=z=>({tag:'building',x:0,y:4,z,w:12,h:8,d:10,player:true,roof:true,grip:true})
const face=9   // the near face of either tower, from the middle

// `at` is how long into the top-out Jump is pressed.
function climb(at,{run=true,stick=1}={}){
  const motor=createMotor({shapes:[floor,tower(14),tower(-14)]})
  motor.reset([0,0,0],Math.PI,0)
  let t=0,pressed=false,topping=false
  const out={speed:0,over:false,back:false}
  for(let i=0;i<500;i++){
    const a=motor.action
    topping ||= a.mode==='vault'
    const jump=!pressed && a.mode==='vault' && a.age>=at
    pressed ||= jump
    motor.step(t+=dt,dt,{x:0,y:i<20?0:pressed?stick:1,run:run&&i>=20,jump},0,0)
    const p=motor.position
    if(pressed && a.mode==='jump') out.speed ||= -motor.velocity.z*Math.sign(-p.z)
    if(pressed && Math.abs(p.z)<face-.5) out.back=true
    // Well past the near edge and still above the deck.
    if(pressed && Math.abs(p.z)>face+3 && p.y>8) out.over=true
  }
  assert.ok(topping,'she climbs to the top')
  return out
}

test('jump at the top of a sprinted climb leaps on over the roof',()=>{
  for(const at of [0,.1,.25]){
    const out=climb(at)
    assert.ok(!out.back,'not thrown off the face, pressed at '+at)
    assert.ok(out.over,'carries on over the roof, pressed at '+at)
    assert.ok(out.speed>15,'at speed: '+out.speed.toFixed(1))
  }
})

test('without the sprint it is still the kick off the face',()=>{
  assert.ok(climb(.1,{run:false}).back)
})

test('with the stick let go it is still the kick off the face',()=>{
  assert.ok(climb(.1,{stick:0}).back)
})

// The same climb, with Jump pressed on the wall `short` metres under the lip.
function early(short,h=8){
  const tall=z=>({...tower(z),y:h/2,h})
  const motor=createMotor({shapes:[floor,tall(14),tall(-14)]})
  motor.reset([0,0,0],Math.PI,0)
  let t=0,pressed=false
  const out={over:false,back:false}
  for(let i=0;i<500;i++){
    const jump=!pressed && motor.action.mode==='wall' && h-motor.position.y<short
    pressed ||= jump
    motor.step(t+=dt,dt,{x:0,y:i<20?0:1,run:i>=20,jump},0,0)
    const p=motor.position
    if(pressed && Math.abs(p.z)<face-.5) out.back=true
    if(pressed && Math.abs(p.z)>face+3 && p.y>h) out.over=true
  }
  assert.ok(pressed,'pressed on the wall')
  return out
}

test('a jump pressed just under the lip still carries over it',()=>{
  // The climb-over itself starts about 1.2 m under the lip.
  for(const short of [1.5,2,2.4]){
    const out=early(short)
    assert.ok(out.over && !out.back,'from '+short+' m under')
  }
})

test('pressed well below the lip it is the kick off the face',()=>{
  assert.ok(early(5,12).back)
})
