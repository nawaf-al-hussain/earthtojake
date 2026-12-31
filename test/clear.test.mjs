// A slide or a stride stops its feet and hands on a face, not through it.
import test from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {slide} from '../src/player/slide.js'
import {clear} from '../src/player/clear.js'
import {figure} from './real-rig.js'

test('the lead leg of a slide folds short of a near face',async()=>{
  const f=await figure()
  let root=f.bone('hip');while(root.parent)root=root.parent
  const low=slide(root,f.bones), stop=clear(root,f.bones)
  const action={mode:'ground',velocity:new Vector3(0,0,14),clearance:0,move:'slide',room:9}
  const pose=()=>{f.step(action);low(f.dt,action,false)}
  for(let i=0;i<40;i++)pose()
  assert.equal(stop(action),false,'nothing ahead, nothing moves')
  const fore=n=>f.at(n).z-root.position.z
  assert(fore('foot_l')>.6,'reaching: '+fore('foot_l'))
  action.room=.35;pose()
  assert(stop(action))
  for(const n of ['foot_l','ball_l','lowerleg_l','hand_l'])assert(fore(n)<.34,n+' '+fore(n))
})

test('legs and arms are held off a wall alongside',async()=>{
  const f=await figure()
  let root=f.bone('hip');while(root.parent)root=root.parent
  const low=slide(root,f.bones), stop=clear(root,f.bones)
  const action={mode:'ground',velocity:new Vector3(0,0,14),clearance:0,move:'slide',room:9,left:9,right:9}
  const pose=()=>{f.step(action);low(f.dt,action,false)}
  for(let i=0;i<40;i++)pose()
  const aside=n=>f.at(n).x-root.position.x
  assert(aside('hand_l')>.3,'arm out: '+aside('hand_l'))
  action.left=.33;pose()
  assert(stop(action))
  for(const n of ['hand_l','lowerarm_l','foot_l','lowerleg_l'])assert(aside(n)<.33,n+' '+aside(n))
})
