import test from 'node:test'
import assert from 'node:assert/strict'
import {trace,clear,push,read,FLY,STEP} from '../src/crowd/trace.js'
import {G} from '../src/game/motor.js'
import {blank,moves,GROUND,AIR,SWING,SWIM,LAND,JUMP,LONG} from '../src/crowd/wire.js'

const state=more=>Object.assign(blank(),{age:LONG},more)
const near=(a,b,by,what='')=>assert.ok(Math.abs(a-b)<=by,what+' '+a+' is not within '+by+' of '+b)
const at=(tr,r)=>{const o={};assert.ok(read(tr,r,o));return o}

test('nothing is known before anything is heard', () => {
  const tr=trace()
  assert.equal(read(tr,0,{}),false)
  push(tr,1000,state({x:5}))
  assert.equal(at(tr,1000).x,5)
  clear(tr)
  assert.equal(read(tr,1000,{}),false)
})

test('between two updates the path passes through both, at their speeds', () => {
  const tr=trace()
  push(tr,1000,state({mode:AIR,x:0,y:50,vx:10,vy:0}))
  push(tr,1200,state({mode:AIR,x:2,y:49.4,vx:10,vy:-6}))
  near(at(tr,1000).x,0,1e-9);near(at(tr,1200).x,2,1e-9)
  near(at(tr,1000).vx,10,1e-9);near(at(tr,1200).vy,-6,1e-9)
  const mid=at(tr,1100)
  near(mid.x,1,.01);near(mid.y,49.85,.02);near(mid.vy,-3,.1)
  // Steadily: no step is longer than the speed allows.
  let last=at(tr,1000)
  for(let r=1010;r<=1200;r+=10){
    const o=at(tr,r)
    near(Math.hypot(o.x-last.x,o.y-last.y),.1,.03)
    last=o
  }
})

test('past the newest it carries on a little way, then holds', () => {
  const tr=trace()
  push(tr,1000,state({mode:GROUND,x:0,vx:4}))
  near(at(tr,1200).x,.8,1e-9)
  // On the ground, only a moment: an edge ahead is not known.
  near(at(tr,1500).x,4*STEP,1e-9)
  near(at(tr,9000).x,4*STEP,1e-9)
  near(at(tr,1500).y,0,1e-9)
  near(at(tr,0).x,-.8,1e-9)
  // The time at it goes on as well.
  const tr2=trace()
  push(tr2,1000,state({mode:AIR,age:.2,touchdown:.9}))
  near(at(tr2,1500).age,.7,1e-9)
  near(at(tr2,1500).touchdown,.4,1e-9)
})

test('past the newest, someone in the air falls as the game has them fall, to where they were to land', () => {
  const tr=trace()
  push(tr,1000,state({mode:AIR,x:0,y:50,vx:6,vy:2,touchdown:.8}))
  const o=at(tr,1500)
  near(o.x,3,1e-9);near(o.y,50+2*.5-G/2*.25,1e-9);near(o.vy,2-G*.5,1e-9)
  // Down to the moment they were to land, and held there.
  const land=at(tr,1800)
  near(land.y,50+2*.8-G/2*.64,1e-9)
  for(const r of [2000,3000])near(at(tr,r).y,land.y,1e-9)
  // With no ground in sight, for as long as anything is carried on.
  const open=trace()
  push(open,1000,state({mode:JUMP,y:80,vy:0,touchdown:Infinity}))
  near(at(open,1000+FLY*1000).y,80-G/2*FLY*FLY,1e-9)
  near(at(open,5000).y,80-G/2*FLY*FLY,1e-9)
  // Not backwards from the first, nor on a line; swinging, round the rope.
  near(at(open,900).y,80,1e-9)
  const swing=trace()
  push(swing,1000,state({mode:AIR,hand:1,ax:0,ay:30,az:0,y:10,vy:0,vx:5,touchdown:Infinity}))
  near(at(swing,2000).y,10,1e-9);near(at(swing,2000).x,5*STEP,1e-9)
  const swung=trace()
  push(swung,1000,state({mode:SWING,hand:1,ax:0,ay:30,az:0,x:0,vx:5}))
  near(at(swung,3000).x,30*Math.sin(5/30*FLY),1e-9)
})

test('drawn far enough behind, a step off an edge a second between updates is walked, then fallen', () => {
  // Updates a second apart: on the roof, then falling since half a second.
  const tr=trace()
  push(tr,1000,state({mode:GROUND,x:0,y:100,vx:4,vy:0,age:3}))
  push(tr,2000,state({mode:AIR,x:4,y:100-G/2*.25,vx:4,vy:-G*.5,age:.5,touchdown:2}))
  // Level until the edge, below it after: never out over the air.
  for(let r=1000;r<=1500;r+=50)near(at(tr,r).y,100,1e-6,'at '+r)
  for(let r=1550;r<=2000;r+=50)assert.ok(at(tr,r).y<100)
  near(at(tr,2000).y,100-G/8,1e-6)
})

test('what they are doing changes at the instant it did, not at the update', () => {
  const tr=trace()
  // Caught a line 50 ms before the second update.
  push(tr,1000,state({mode:AIR,age:.8,y:60,vy:-20,vz:20}))
  push(tr,1200,state({mode:SWING,age:.05,hand:1,ax:0,ay:30,az:20,y:56,z:4,vy:-20,vz:22,tension:.5}))
  const before=at(tr,1140),after=at(tr,1160)
  assert.equal(before.mode,AIR)
  assert.equal(before.hand,0)
  assert.equal(before.serial,0)
  near(before.age,.94,1e-6)
  assert.equal(after.mode,SWING)
  assert.equal(after.hand,1)
  assert.ok(after.serial>0)
  near(after.age,.01,1e-6)
  near(after.tension,.5,1e-9)
  // The anchor is in the world, not from the body.
  near(after.ay,86,1e-9);near(after.az,24,1e-9)
  // With no age to go by, half way.
  const tr2=trace()
  push(tr2,1000,state({mode:GROUND}))
  push(tr2,1200,state({mode:SWIM}))
  assert.equal(at(tr2,1090).mode,GROUND)
  assert.equal(at(tr2,1110).mode,SWIM)
})

test('a landing is fallen to and run from, not smoothed through', () => {
  const tr=trace()
  // Falling at 30 m/s, 3.2 m above a roof at y=40; lands 100 ms later and
  // runs on at 8 m/s.
  push(tr,1000,state({mode:AIR,age:1,x:0,y:43.2,vx:8,vy:-30,touchdown:.1}))
  push(tr,1200,state({mode:LAND,age:.1,x:1.6,y:40,vx:8,vy:0,impact:31}))
  let lowest=Infinity
  for(let r=1000;r<=1200;r+=5){
    const o=at(tr,r)
    lowest=Math.min(lowest,o.y)
    if(r<1100){assert.equal(o.mode,AIR);assert.ok(o.vy<-25,'still falling at '+r)}
    else{assert.equal(o.mode,LAND);near(o.y,40,1e-6);near(o.vy,0,1e-9);near(o.impact,31,1e-9)}
    near(o.x,(r-1000)*.008,.02)
  }
  // Never through the roof.
  assert.ok(lowest>=40-1e-6)
  near(at(tr,1095).y,40.15,.1)
  near(at(tr,1050).touchdown,.05,1e-6)
})

test('a jump leaves the ground at the instant it was made', () => {
  const tr=trace()
  push(tr,1000,state({mode:GROUND,x:0,y:10,vx:6}))
  push(tr,1200,state({mode:JUMP,age:.08,x:1.2,y:10.5,vx:6,vy:6}))
  for(let r=1000;r<1120;r+=10){near(at(tr,r).y,10,1e-6);assert.equal(at(tr,r).mode,GROUND)}
  assert.equal(at(tr,1130).mode,JUMP)
  assert.ok(at(tr,1160).y>10.05)
  near(at(tr,1200).y,10.5,1e-6)
})

test('a line keeps its anchor for as long as it is one line', () => {
  const tr=trace()
  const o={}
  push(tr,1000,state({mode:SWING,age:.1,hand:1,x:0,y:50,ax:5,ay:40,az:20}))
  read(tr,1000,o)
  const first=o.serial,anchor=[o.ax,o.ay,o.az]
  // The same line as the body moves: the anchor heard shifts by the
  // format's rounding, but the line's stays where it was first heard.
  push(tr,1200,state({mode:SWING,age:.3,hand:1,x:4,y:47,ax:1.06,ay:43.06,az:20}))
  push(tr,1400,state({mode:SWING,age:.5,hand:1,x:8,y:45,ax:-3,ay:44.94,az:20.06}))
  read(tr,1400,o)
  assert.equal(o.serial,first)
  assert.deepEqual([o.ax,o.ay,o.az],anchor)
  // Let go and caught again with the same hand: a new line.
  push(tr,1600,state({mode:SWING,age:.04,hand:1,x:12,y:44,ax:6,ay:50,az:30}))
  read(tr,1600,o)
  assert.notEqual(o.serial,first)
  assert.equal(o.ax,18)
  // The other hand: a new line.
  const second=o.serial
  push(tr,1800,state({mode:SWING,age:.2,hand:2,x:16,y:44,ax:2,ay:50,az:30}))
  read(tr,1800,o)
  assert.notEqual(o.serial,second)
  // And far from the last, whatever the hand.
  const third=o.serial
  push(tr,2000,state({mode:SWING,age:.4,hand:2,x:20,y:44,ax:40,ay:50,az:30}))
  read(tr,2000,o)
  assert.notEqual(o.serial,third)
})

test('a move begins at its own instant within what they are doing', () => {
  const tr=trace()
  push(tr,1000,state({mode:GROUND,vx:9}))
  push(tr,1200,state({mode:GROUND,vx:5,move:7,moveAge:.12}))
  assert.equal(at(tr,1070).move,0)
  assert.equal(at(tr,1090).move,7)
  near(at(tr,1090).moveAge,.01,1e-6)
  assert.equal(at(tr,1070).mode,GROUND)
})

test('past the newest, a swinging player keeps round the rope\'s sphere', () => {
  const tr=trace()
  // Under an anchor 30 m away, moving along the rope at 5 m/s: the radius
  // turns at 5/30 of a radian a second, in the plane rope and speed make.
  push(tr,1000,state({mode:SWING,hand:1,x:0,y:0,z:0,ax:0,ay:30,az:0,vx:5,vy:0,vz:0}))
  const arc=dt=>{const th=5/30*dt;return{x:30*Math.sin(th),y:30-30*Math.cos(th),z:0,
    vx:5*Math.cos(th),vy:5*Math.sin(th),vz:0}}
  for(const dt of [.1,.6,FLY]){
    const o=at(tr,1000+dt*1000),w=arc(dt)
    near(Math.hypot(o.x,o.y-30,o.z),30,1e-6,'radius at dt '+dt)
    near(Math.hypot(o.vx,o.vy,o.vz),5,1e-6,'speed at dt '+dt)
    near(o.x,w.x,1e-6,'x at dt '+dt);near(o.y,w.y,1e-6,'y at dt '+dt)
    near(o.vx,w.vx,1e-6,'vx at dt '+dt);near(o.vy,w.vy,1e-6,'vy at dt '+dt)
    near(o.z,0,1e-9,'in the rope\'s plane at dt '+dt)
  }
  // Carried no further than anything else: the same far point, held.
  const last=at(tr,1000+FLY*1000)
  for(const r of [2201,3000,9000]){
    const o=at(tr,r)
    near(o.x,last.x,1e-9,'held at '+r);near(o.y,last.y,1e-9,'held at '+r)
  }
  // Backwards too, still on the sphere, the other way along the arc.
  const back=at(tr,900)
  near(Math.hypot(back.x,back.y-30,back.z),30,1e-6,'radius backwards')
  near(back.x,30*Math.sin(-5/30*.1),1e-6,'x backwards')
})

test('a swinging carry meets the next state without a tear', () => {
  const tr=trace()
  push(tr,1000,state({mode:SWING,hand:1,x:0,y:0,z:0,ax:0,ay:30,az:0,vx:5}))
  // Where the carry says they will be six tenths on: exactly on the arc.
  const carried=at(tr,1600)
  near(carried.x,30*Math.sin(.6*5/30),1e-6,'carried x')
  near(carried.y,30-30*Math.cos(.6*5/30),1e-6,'carried y')
  // The next state lands there, rope and speed as the arc left them, so
  // nothing had to be snapped back.
  push(tr,1600,state({mode:SWING,hand:1,x:carried.x,y:carried.y,ax:0,ay:30,
    vx:carried.vx,vy:carried.vy}))
  near(at(tr,1600).x,carried.x,1e-9,'through the new state')
  // Between the two the path keeps to the rope, near enough to see.
  for(let r=1050;r<1600;r+=50){
    const o=at(tr,r)
    assert.ok(Math.abs(Math.hypot(o.x,o.y-30,o.z)-30)<.05,'off the rope at '+r)
  }
  // And past it, the sphere carries on from the newer state.
  const o=at(tr,2100)
  near(Math.hypot(o.x,o.y-30,o.z),30,1e-6,'radius past the newer state')
})

test('a swing the rope cannot carry round goes straight as before', () => {
  // No speed at all: held.
  const still=trace()
  push(still,1000,state({mode:SWING,hand:1,x:3,y:0,ax:0,ay:30}))
  for(const r of [1400,2200])near(at(still,r).x,3,1e-9,'held at '+r)
  // No rope: the anchor on the body itself.
  const taut=trace()
  push(taut,1000,state({mode:SWING,hand:1,x:0,vx:5,ax:0,ay:0}))
  near(at(taut,1200).x,1,1e-9,'straight with no rope')
  // Only a slide along the rope: no turn to keep.
  const out=trace()
  push(out,1000,state({mode:SWING,hand:1,x:0,y:0,ax:0,ay:30,vy:-5}))
  near(at(out,1100).y,-.5,1e-9,'slide along the rope')
})

test('a paused swing holds where they stopped, however long after', () => {
  const tr=trace()
  push(tr,1000,state({mode:SWING,hand:1,x:1,y:2,ax:0,ay:30,vx:5,paused:true}))
  for(const r of [1000,2000,6000]){
    const o=at(tr,r)
    near(o.x,1,1e-9,'x at '+r);near(o.y,2,1e-9,'y at '+r)
    assert.equal(o.paused,true)
  }
})

test('two updates too far apart are not one movement', () => {
  const tr=trace()
  push(tr,1000,state({x:0}))
  push(tr,1200,state({x:900}))
  assert.equal(at(tr,1090).x,0)
  assert.equal(at(tr,1110).x,900)
  const tr2=trace()
  push(tr2,1000,state({x:0,vx:5}))
  push(tr2,4000,state({x:10,vx:5}))
  assert.equal(at(tr2,2000).x,0)
  assert.equal(at(tr2,3000).x,10)
})

test('the heading turns the short way round', () => {
  const tr=trace()
  push(tr,1000,state({yaw:.1}))
  push(tr,1200,state({yaw:2*Math.PI-.1}))
  near(at(tr,1100).yaw,0,1e-9)
})

test('someone paused is held where and as they stopped, however long after', () => {
  const tr=trace()
  push(tr,1000,state({mode:AIR,x:0,y:50,vx:10,vy:-5,age:.2,touchdown:.9,move:moves.indexOf('zip'),moveAge:.1}))
  push(tr,1100,state({mode:AIR,x:1,y:49.5,vx:10,vy:-5,age:.3,touchdown:.8,paused:true}))
  // On the way to where they stopped, as any movement.
  const mid=at(tr,1050)
  assert.equal(mid.paused,false);near(mid.x,.5,.02)
  // Then held, still and unchanging, with no drift along their speed.
  const first=at(tr,1100)
  for(const r of [1100,1300,2400,9000,61000]){
    const o=at(tr,r)
    assert.equal(o.paused,true)
    for(const k of ['x','y','z','age','touchdown','moveAge'])near(o[k],first[k],1e-9,k)
    assert.equal(o.move,first.move)
  }
  near(first.x,1,1e-9);near(first.y,49.5,1e-9);near(first.age,.3,1e-9)
  // The move they were in is still shown, as far into it as it was.
  assert.equal(moves[first.move],'zip');near(first.moveAge,.2,1e-9)
  // Their speed is kept, as how they looked, but not followed.
  near(first.vx,10,1e-9)
  // Moving again, they go on from there.
  push(tr,70000,state({mode:AIR,x:1,y:49.5,vx:10,vy:-5}))
  assert.equal(at(tr,70500).paused,false)
  near(at(tr,70500).x,6,1e-9)
})
