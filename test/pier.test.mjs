import test from 'node:test'
import assert from 'node:assert/strict'
import {createMotor} from '../src/game/motor.js'

const solid={grip:true,roof:true,camera:true,player:true}
// A jetty in open water, its deck just above the surface.
const jetty={x:0,y:-23.2,z:-20,w:8,h:2.9,d:8,tag:'pier',...solid}

test('a jump while pulling up out of the water for the first time keeps the player in the world',()=>{
  for(const late of [1,4,9,15]){
    const motor=createMotor({shapes:[jetty],crossing:true,waterAt:()=>true,edges:[['x',-4e3,1],['x',4e3,-1],['z',-4e3,1],['z',4e3,-1]]})
    motor.reset([0,-22.92,-12],Math.PI)
    let up=null
    for(let i=0;i<240;i++){
      if(motor.action.mode==='vault')up??=i
      const jump=up!==null&&i>=up+late&&i<up+late+3
      motor.step(i/60,1/60,{x:0,y:1,run:false,walk:false,grip:false,jump,jumpDown:jump&&i===up+late,dive:false},0,0)
    }
    assert.ok(up!==null,'never pulled up onto the jetty')
    for(const n of [...motor.position.toArray(),...motor.velocity.toArray()])assert.ok(Number.isFinite(n),'lost after a jump '+late+' ticks in')
  }
})
