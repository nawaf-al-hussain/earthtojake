// The others' bodies and how near they thin (src/crowd/solid.js): the push
// out of each one the player runs into, and the two ways a light figure
// fades — the room's, thinning near, and the fork's, standing where it is.
import test from 'node:test'
import assert from 'node:assert/strict'
import {pushOut,fadeOf,RADIUS,WINDOW,CAP,CLEAR_CAMERA,CLEAR_PLAYER,INSIDE} from '../src/crowd/solid.js'

const near=(a,b,x=.0001)=>Math.abs(a-b)<x

test('the push: out to the body\'s edge, never past half a metre a frame',()=>{
  const R=RADIUS
  // Standing inside a body, the player is pushed out along the way they
  // came, to the body's edge.
  const p={x:3.4,y:0,z:0}
  assert.equal(pushOut(p,3,0),true)
  assert.ok(near(Math.hypot(p.x-3,p.z-0),R),Math.hypot(p.x-3,p.z))
  // A deep overlap is capped: no shove past CAP metres in one frame.
  const deep={x:3.02,y:5,z:0}
  const was={x:deep.x,z:deep.z}
  assert.equal(pushOut(deep,3,0),true)
  assert.ok(near(deep.x-was.x,CAP))
  // Already clear: nothing moves.
  const clear={x:3+R+.01,y:0,z:0}
  assert.equal(pushOut(clear,3,0),false)
  assert.equal(clear.x,3+R+.01)
  // Dead centre — no normal to read — shoves along +x.
  const dead={x:3,y:0,z:0}
  assert.equal(pushOut(dead,3,0),true)
  assert.ok(dead.x>3)
  assert.equal(dead.z,0)
  // A diagonal body pushes along its own normal.
  const side={x:3+R/2,y:0,z:R/2}
  pushOut(side,3,0)
  const d=Math.hypot(side.x-3,side.z)
  assert.ok(near(d,R))
})

test('the height window and the measures the push works by',()=>{
  assert.equal(WINDOW,1.9)
  assert.equal(CAP,.45)
  assert.ok(RADIUS>.5&&RADIUS<.8)
})

test('the room\'s way (ghost): a light figure thins from the camera and the player as they draw near',()=>{
  const far=400,farLine=800,hold=0
  // Close to both: all but gone.
  const close=fadeOf(1.7,1.2,far,farLine,hold,true)
  assert.ok(close<.25,close)
  // At the room's own clear distances: fully shown.
  const mid=fadeOf(6,6,far,farLine,hold,true)
  assert.equal(mid,1)
  // At the edge of the reach: gone.
  assert.equal(fadeOf(far,20,far,farLine,hold,true),0)
  // The player matters on their own: near them, far from the camera, still thins.
  const byPlayer=fadeOf(30,1.2,far,farLine,hold,true)
  assert.ok(byPlayer<1,byPlayer)
})

test('the fork\'s way: no one thins for coming close, whatever the distance',()=>{
  const far=400,farLine=800
  // Where the room's way is nearly gone, the fork's is fully shown.
  const close=fadeOf(1.7,1.2,far,farLine,0,false)
  assert.equal(close,1)
  assert.equal(fadeOf(1.5,1,far,farLine,0,false),1)
  assert.equal(fadeOf(30,.4,far,farLine,0,false),1)
  // Only the camera clearing its own view — inside the figure itself —
  // thins anything: nothing at INSIDE, and a little way out from it, gone
  // by 1.35 metres. No player's nearness is asked anywhere in it.
  assert.equal(fadeOf(INSIDE,1,far,farLine,0,false),0)
  const clearing=fadeOf(.9,.5,far,farLine,0,false)
  assert.ok(clearing>0&&clearing<1,clearing)
})

test('the room\'s far edge fades a figure as it always did, and a line holds its holder past it',()=>{
  const far=400,farLine=800
  // Both ways fade out at the reach.
  assert.equal(fadeOf(far,20,far,farLine,0,true),0)
  assert.equal(fadeOf(far,20,far,farLine,0,false),0)
  // Swinging (hold 1): kept past the figures' reach, to the lines'.
  const held=fadeOf(far,20,far,farLine,1,true)
  assert.ok(held>.9,held)
  // And gone past even that.
  assert.equal(fadeOf(farLine,20,far,farLine,1,false),0)
  // Within the lines' last stretch, a swinging figure is partway kept.
  const part=fadeOf(760,20,far,farLine,1,true)
  assert.ok(part>0&&part<1,part)
})

test('the room\'s own clear distances, as the room drew them',()=>{
  assert.deepEqual(CLEAR_CAMERA,[1.6,4.5])
  assert.deepEqual(CLEAR_PLAYER,[1.2,3.2])
})
