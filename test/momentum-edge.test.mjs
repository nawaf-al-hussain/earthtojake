// Letting go at a run near a roof's edge leaves her on the roof.
import test from 'node:test'
import assert from 'node:assert/strict'
import {createMotor} from '../src/game/motor.js'

const beat=1/60
const roof={tag:'building',x:0,y:-5,z:0,w:40,h:10,d:16}   // its top at 0, 8 m either way in z

test('released a stride short of the edge, she stops on the roof',()=>{
  for(const run of [false,true]){
    const motor=createMotor({shapes:[roof]})
    motor.reset([0,0,-6],0,0)
    let t=0
    const step=input=>motor.step(t+=beat,beat,{x:0,y:0,...input},0,0)
    for(let i=0;i<30;i++)step({})
    const p=motor.position
    // run at an edge until 0.6 m of roof is left, then let go
    for(let i=0;i<600;i++){
      if(Math.abs(p.z)>7.25 && i>20)break
      step({y:1,run})
    }
    const left=8-Math.abs(p.z), speed=motor.runSpeed
    for(let i=0;i<90;i++)step({})
    assert(speed>4,'at a run: '+speed)
    assert(left>.3,'released on the roof: '+left)
    assert(Math.abs(p.y)<.3 && Math.abs(p.z)<8.05,`fell: y ${p.y.toFixed(2)} z ${p.z.toFixed(2)} from ${left.toFixed(2)} m`)
  }
})
