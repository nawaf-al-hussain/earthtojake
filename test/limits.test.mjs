import test from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {geometry} from '../src/game/motion/geometry.js'
import {limits} from '../src/game/motion/limits.js'

// A body stands at the origin, clear of every solid by the cylinder's 35 cm.
const at=new Vector3()
function city(...shapes){
  const bounds=limits(geometry({shapes:shapes.map(s=>({tag:'building',...s}))},at))
  bounds.gather(at)
  return bounds
}
const wall={x:0,y:2,z:1.36,w:8,h:6,d:2}        // its face at z = .36
const parapet={x:0,y:.4,z:.45,w:8,h:.8,d:.15}  // thinner than a stride

test('a point in the open is left alone',()=>{
  const p=new Vector3(.2,.4,-.6)
  assert.equal(city(wall,parapet).confine(p,.03),false)
  assert.deepEqual(p.toArray(),[.2,.4,-.6])
})

test('a shoe in a wall comes back out of the face it went in by',()=>{
  const p=new Vector3(.1,.2,.6),bounds=city(wall)
  assert(bounds.depth(p,.03)>.2)
  bounds.confine(p,.03)
  assert(p.z<.33&&p.z>.32,`z ${p.z}`)
  assert.equal(p.x,.1)
  assert.equal(bounds.depth(p,.03),0)
})

test('a shoe past a thin parapet is still out of bounds',()=>{
  const p=new Vector3(.1,.2,.8),bounds=city(parapet)
  assert(bounds.depth(p,.01)>0,'It reached through')
  bounds.confine(p,.01)
  assert(p.z<.375,`z ${p.z}`)
})

test('a shoe over a parapet may pass, and one just below its top steps up',()=>{
  const over=new Vector3(0,.85,.6),low=new Vector3(0,.77,.46),bounds=city(parapet)
  assert.equal(bounds.confine(over,.01),false)
  bounds.confine(low,.01)
  assert(low.y>.81&&low.y<.82&&low.z===.46)
})

test('a hand cutting a corner goes round it',()=>{
  const bounds=city({x:1.4,y:2,z:1.4,w:2,h:6,d:2})
  const p=new Vector3(.45,1.2,.8)
  bounds.confine(p,.02)
  assert(p.x<.381&&p.x>.36&&Math.abs(p.z-.8)<1e-9,p.toArray().join())
})

test('a turned wall and a round post keep their own shape',()=>{
  const yaw=Math.PI/4,c=Math.SQRT1_2
  const turned=city({...wall,x:1.36*c,z:1.36*c,yaw}),p=new Vector3(.5,.5,.5)
  turned.confine(p,0)
  assert(Math.abs((p.x+p.z)*c-.36)<.005)
  const post=city({x:0,y:1,z:.5,h:4,r:.1}),q=new Vector3(.02,.5,.46)
  post.confine(q,.05)
  assert(Math.hypot(q.x,q.z-.5)>=.15)
  assert.equal(post.depth(q,.05),0)
})

test('a sole rests on its floor and is lifted out of it',()=>{
  const bounds=city({x:0,y:-1,z:0,w:20,h:2,d:20})
  const rest=new Vector3(0,.001,.3),sunk=new Vector3(0,-.1,.3)
  assert.equal(bounds.confine(rest,.01),false)
  bounds.confine(sunk,.01)
  assert(sunk.y>-.02&&sunk.y<.01)
})

test('wedged between two walls it still ends in bounds',()=>{
  const bounds=city(wall,{x:0,y:2,z:-1.36,w:8,h:6,d:2},{x:1.36,y:2,z:0,w:2,h:6,d:8})
  for(let i=0;i<200;i++){
    const a=i*2.4,r=.3+i*.004
    const p=new Vector3(Math.sin(a)*r,.2+(i%7)*.2,Math.cos(a)*r)
    bounds.confine(p,.05)
    assert(bounds.depth(p,.05)<.003,`Case ${i} left ${bounds.depth(p,.05)} m in`)
  }
})

test('what the body walks through does not hold a hand back',()=>{
  const p=new Vector3(0,1,.6)
  assert.equal(city({...wall,player:false}).confine(p,.03),false)
})
