// A sheer face holds her: hang, go across, climb down and round the corners.
// Dive drops and jump kicks off, as before. (Claude's wallmoves-v2 motor
// half; the wall-moves name belongs to the brace-jump contracts.)
import test from 'node:test'
import assert from 'node:assert/strict'
import {createMotor} from '../src/game/motor.js'

const dt=1/60
const street={tag:'building',x:0,y:-1,z:-200,w:900,h:2,d:800}
const tower=(w=60,x=0)=>({tag:'building',grip:true,roof:true,x,y:30,z:-120,w,h:60,d:16})

function climber(shapes=[street,tower()]){
  const motor=createMotor({shapes})
  motor.reset([0,0,-106],Math.PI,0)
  let t=0
  const go=(n,input={},each)=>{for(let i=0;i<n;i++){motor.step(t+=dt,dt,input,0,0);each?.(motor)}}
  go(100,{y:1})
  assert.equal(motor.action.mode,'wall')
  return {motor,go,p:motor.position}
}

test('letting go of the stick hangs her where she is',()=>{
  const {motor,go,p}=climber()
  go(30); const y=p.y
  go(600)
  assert.equal(motor.action.mode,'wall')
  assert.ok(Math.abs(p.y-y)<.05,'moved '+(p.y-y).toFixed(2))
})

test('a sideways stick takes her across without leaving the face',()=>{
  const {motor,go,p}=climber()
  const x=p.x,y=p.y
  go(60,{x:1},m=>assert.equal(m.action.mode,'wall'))
  assert.ok(p.x-x>3,'across '+(p.x-x).toFixed(2))
  assert.ok(Math.abs(p.y-y)<.6,'level, '+(p.y-y).toFixed(2))
  assert.ok(Math.abs(p.z+111.65)<.08,'on the face '+p.z)
})

test('a backward stick climbs down and steps off onto the street',()=>{
  const {motor,go,p}=climber()
  const y=p.y
  go(30,{y:-1})
  assert.equal(motor.action.mode,'wall')
  assert.ok(p.y<y-1.5,'down '+(y-p.y).toFixed(2))
  let grounded=false
  go(900,{y:-1},m=>grounded ||= m.action.mode==='ground')
  assert.ok(grounded,'reached the street')
  assert.ok(p.y<.1)
})

for(const sign of [1,-1]){
  test('she rounds the '+(sign>0?'right':'left')+' corner and carries on across the next face',()=>{
    const {motor,go,p}=climber([street,tower(8)])
    const y=p.y
    let prev=p.clone(), jump=0
    go(110,{x:sign},m=>{
      assert.equal(m.action.mode,'wall')
      jump=Math.max(jump,prev.distanceTo(m.position)); prev=m.position.clone()
    })
    assert.ok(motor.action.wall.x*sign>.999,'on the side face')
    assert.ok(Math.abs(p.x-sign*4.35)<.1,'against it '+p.x)
    assert.ok(p.z<-113,'travelled along it '+p.z)
    assert.ok(Math.abs(p.y-y)<.6,'level')
    assert.ok(jump<.15,'no jump in position, '+jump.toFixed(3))
  })
}

test('a diagonal climb goes round the corner and keeps climbing',()=>{
  const {motor,go,p}=climber([street,tower(8)])
  go(100,{x:1,y:.5},m=>assert.equal(m.action.mode,'wall'))
  assert.ok(motor.action.wall.x>.999,'on the side face')
  assert.ok(p.z<-113,'travelled along it '+p.z)
})

test('dive drops off the face and jump kicks away',()=>{
  const a=climber(); a.go(3,{dive:true})
  assert.equal(a.motor.action.mode,'air')
  const b=climber(); b.go(1,{jump:true,jumpDown:true}); b.go(6)
  assert.notEqual(b.motor.action.mode,'wall')
})
