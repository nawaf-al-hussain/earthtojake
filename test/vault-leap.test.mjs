// The vault leap: Jump during a sprinting vault waits for the top, then
// springs long with the sprint's pace. It never cuts through the obstacle.
import test from 'node:test'
import assert from 'node:assert/strict'
import {createMotor} from '../src/game/motor.js'

const dt=1/60
const floor={tag:'building',x:0,y:-5,z:0,w:80,h:10,d:80}
const box=(z,h,d)=>({tag:'prop',x:0,y:h/2,z,w:8,h,d,player:true,roof:true,grip:true})

// `at` is how long into the vault Jump is pressed; null for never.
function vault(at,{h=1,d=1.4,run=true}={}){
  const motor=createMotor({shapes:[floor,box(7,h,d),box(-7,h,d)]})
  motor.reset([0,0,0],0,0)
  let t=0,pressed=false
  const out={vaulted:false,inside:0,speed:0,lift:0,jumpAge:null,far:0}
  for(let i=0;i<150;i++){
    const a=motor.action
    const jump=!pressed && at!=null && a.mode==='vault' && a.age>=at
    pressed ||= jump
    motor.step(t+=dt,dt,{x:0,y:i<20?0:1,run:run&&i>=20,jump},0,0)
    const p=motor.position
    if(a.mode==='vault'){out.vaulted=true;out.age=a.age}
    if(a.mode==='jump' && out.jumpAge==null){
      out.jumpAge=out.age
      out.speed=Math.hypot(motor.velocity.x,motor.velocity.z)
      out.lift=motor.velocity.y
    }
    const depth=Math.min(d/2-Math.abs(Math.abs(p.z)-7),h-p.y)
    out.inside=Math.max(out.inside,depth)
    out.far=Math.max(out.far,Math.abs(p.z))
  }
  return out
}

for(const [name,shape] of [['box',{}],['tall box',{h:1.2}],['bench',{h:.8,d:.45}]]){
  test(`jump during a sprinting vault springs off the top of a ${name}`,()=>{
    const plain=vault(null,shape)
    for(const at of [0,.1,.25]){
      const out=vault(at,shape)
      assert.ok(out.jumpAge>=.15,'not before the top: '+out.jumpAge)
      assert.ok(out.speed>20,'long: '+out.speed.toFixed(1))
      assert.ok(out.inside<=plain.inside+.05,`no cutting through: ${out.inside.toFixed(2)}`)
      assert.ok(out.far>9,'clear of it: '+out.far.toFixed(2))
    }
  })
}

test('without the press the vault is as it was',()=>{
  const out=vault(null)
  assert.ok(out.vaulted)
  assert.equal(out.jumpAge,null)
})
