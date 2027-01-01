// The sprint climb runs on the face: measured on the real rig, a sole is on
// the brick through most of the stride and no leg goes into it.
import test from 'node:test'
import assert from 'node:assert/strict'
import {createMotor} from '../src/game/motor.js'
import {own,W} from '../scripts/posebook/rig.mjs'

const dt=1/60, FACE=-112

for(const [name,x] of [['straight',0],['on the diagonal',.7]]){
  test('a sprint climb '+name+' plants its soles on the wall',async()=>{
    const street={tag:'building',x:0,y:-1,z:-200,w:900,h:2,d:800}
    const tower={tag:'building',grip:true,roof:true,x:0,y:30,z:-120,w:80,h:60,d:16}
    const motor=createMotor({shapes:[street,tower]})
    motor.reset([0,0,-106],Math.PI,0)
    const m=await own(false)
    let t=0, first=true, on=0, planted=0
    for(let i=0;i<400 && on<120;i++){
      motor.step(t+=dt,dt,{x:on>20?x:0,y:1,run:true},0,0)
      const p=motor.position, action=motor.action
      m.frame({x:p.x,y:p.y,z:p.z,yaw:motor.yaw,pace:motor.runSpeed,action},t,dt,first)
      first=false
      if(action.mode!=='wall' || ++on<30)continue
      // The toe joint sits a sole's thickness off the face when planted.
      const toe=Math.min(...['ball_l','ball_r'].map(n=>W(m.bones,n).z-FACE))
      if(toe<.11)planted++
      for(const n of ['lowerleg_l','lowerleg_r','foot_l','foot_r','ball_l','ball_r'])
        assert(W(m.bones,n).z>FACE,n+' inside the wall')
    }
    assert.equal(on,120,'climbed')
    assert(planted>=.7*91,'planted '+planted+' of 91 ticks')
  })
}

// Crawling and hanging: nothing goes through the brick, and hanging still
// every hand and sole rests on the face. The moving cases lift limbs by
// design (the come-through of the stroke), so only the plane matters there.
// The read carries a 3 cm skin: the rig's ease rounds the solved pose,
// whose wrist plant holds 3 cm short of the brick — the same blend the
// landing contracts read through.
for(const [name,after] of [['climbing',{y:1}],['hanging',{}],['crossing',{x:1}],['climbing down',{y:-1}]]){
  test(name+', her hands and feet stay on the wall',async()=>{
    const street={tag:'building',x:0,y:-1,z:-200,w:900,h:2,d:800}
    const tower={tag:'building',grip:true,roof:true,x:0,y:30,z:-120,w:80,h:60,d:16}
    const motor=createMotor({shapes:[street,tower]})
    motor.reset([0,0,-106],Math.PI,0)
    const m=await own(false)
    let t=0, first=true, on=0, far=0
    let minGap=Infinity
    for(let i=0;i<500 && on<140;i++){
      motor.step(t+=dt,dt,on<80?{y:1}:after,0,0)
      const p=motor.position, action=motor.action
      m.frame({x:p.x,y:p.y,z:p.z,yaw:motor.yaw,pace:motor.runSpeed,action},t,dt,first)
      first=false
      if(action.mode!=='wall' || ++on<90)continue
      for(const n of ['hand_l','hand_r','ball_l','ball_r']){
        const gap=W(m.bones,n).z-FACE
        minGap=Math.min(minGap,gap)
        if(gap>.25)far++
      }
    }
    assert.equal(on,140,'stayed on')
    assert(minGap>-.03,'a limb through the brick: '+(minGap*100).toFixed(1)+' cm')
    if(name==='hanging')assert.equal(far,0,'a still hang leaves the brick')
  })
}
