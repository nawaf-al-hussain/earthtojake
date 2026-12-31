// The timed roll: a tap of dive just before a hard touchdown, stick held,
// keeps speed and allows a long leap. Without the tap nothing changes.
import test from 'node:test'
import assert from 'node:assert/strict'
import {createMotor} from '../src/game/motor.js'

const dt=1/60
const floor={tag:'building',x:0,y:-5,z:-500,w:200,h:10,d:1400}

// Falls from 20 m at 36 m/s along the roof. `taps` are seconds before the
// touchdown at which dive is pressed; `jump` presses jump that long after it.
function fall({taps=[],hold=1,jump=null,height=20}={}){
  const motor=createMotor({shapes:[floor]})
  motor.reset([0,0,0],Math.PI,0)
  motor.position.set(0,height,0)
  motor.velocity.set(0,0,-36)
  motor.action.mode='air'
  let t=0,landed=null,prev=Infinity
  const out={rolled:false}
  for(let i=0;i<400;i++){
    const eta=motor.action.touchdown??Infinity
    const dive=taps.some(at=>prev>at && eta<=at)
    if(landed==null) prev=eta
    const since=landed==null ? -1 : t-landed
    const press=jump!=null && since>=jump && since<jump+dt*1.5
    motor.step(t+=dt,dt,{x:0,y:hold,dive,jump:press},0,0)
    const speed=Math.hypot(motor.velocity.x,motor.velocity.z)
    if(landed==null && motor.action.mode==='land') landed=t
    if(landed!=null){
      if(motor.action.move==='roll') out.rolled=true
      if(out.speed==null && t-landed>=.5) out.speed=speed
      if(press){ out.leapSpeed=speed; out.leapLift=motor.velocity.y }
      if(t-landed>1.5) break
    }
  }
  assert.ok(landed!=null,'she lands')
  return out
}

test('a timed tap keeps more of the speed through the roll',()=>{
  const plain=fall(),timed=fall({taps:[.1]})
  assert.ok(timed.rolled,'it rolls')
  assert.ok(timed.speed>plain.speed+6,`${timed.speed.toFixed(1)} against ${plain.speed.toFixed(1)}`)
})

test('too early, mashed, or with the stick let go, it is an ordinary landing',()=>{
  assert.equal(fall({taps:[.45]}).speed,fall().speed,'too early')
  assert.equal(fall({taps:[.35,.1]}).speed,fall().speed,'mashed')
  // The tap still nudges the fall itself, so: no gain rather than identical.
  assert.ok(fall({taps:[.1],hold:0}).speed<fall({hold:0}).speed+.5,'no stick')
})

test('jump out of a clean roll leaps long and low',()=>{
  const plain=fall({jump:.3}),timed=fall({taps:[.1],jump:.3})
  assert.ok(timed.leapSpeed>plain.leapSpeed+5,`${timed.leapSpeed} against ${plain.leapSpeed}`)
  assert.ok(timed.leapLift<plain.leapLift,'and lower')
})
