// The sprint's wall speeds answer the owner's verdict: the sprint held
// climbs faster than the crawl and runs a face faster than the plain
// run, instead of only looking different from either. The pace is the
// physics' own — climbBoost beside the crawl's schedule, wallPace beside
// the run's bleed, sprintRate beside the run-up's cycle — so the
// contracts pin the floors, the take-up, the settle and one climb on the
// tower where the two paces meet the same brick.
import test from 'node:test'
import assert from 'node:assert/strict'
import { climbBoost, CLIMB } from '../src/game/motion/parkour.js'
import { wallPace, RUN } from '../src/game/motion/wallrun.js'
import { sprintRate } from '../src/player/acrobat.js'
import { createMotor } from '../src/game/motor.js'

const HZ = 60, dt = 1/HZ, beat = dt
const close = (a,b) => Math.abs(a-b) < 1e-9

const ground = {tag:'building',x:0,y:-1,z:-200,w:600,h:2,d:800}
const tower = (x,z,w,d,h) => ({tag:'building',grip:true,x,y:h/2,z,w,h,d})

test('the crawl keeps its own pace: no sprint adds nothing',()=>{
  // The boost is the sprint's extra and only that. Held false, it stays
  // exactly zero, so the climb's schedule — and every race recorded on
  // it — is the one that shipped.
  let boost = 0
  for(let i = 0;i < 4*HZ;i++) boost = climbBoost(false,dt,boost)
  assert.ok(close(boost,0),'the crawl\'s pace carries no boost')
})

test('the sprint takes the climb up on the stride, never jumps it',()=>{
  let boost = 0
  for(let i = 0;i < 8*HZ;i++){
    const next = climbBoost(true,dt,boost)
    assert.ok(next > boost,'the take-up only climbs')
    assert.ok(next <= CLIMB.extra,'never past the sprint\'s own extra')
    boost = next
  }
  assert.ok(close(boost,CLIMB.extra),'the sprint\'s floor is the whole extra')
  // Prompt enough to feel: nine tenths of the extra inside .8 s.
  let early = 0
  for(let i = 0;i < Math.round(.8*HZ);i++) early = climbBoost(true,dt,early)
  assert.ok(early > .9*CLIMB.extra,`the take-up is prompt (${early.toFixed(2)})`)
})

test('letting the sprint go settles back on the crawl\'s own constant',()=>{
  // The same .85 s constant the arrival's carry spends itself on: the
  // settle traces the exponential, tick for tick.
  let boost = CLIMB.extra
  for(let i = 0;i < 3*HZ;i++){
    const next = climbBoost(false,dt,boost)
    assert.ok(next < boost,'the settle only comes down')
    const want = CLIMB.extra*Math.exp(-CLIMB.settle*(i+1)*dt)
    assert.ok(Math.abs(next-want) < 1e-6,`the settle is the .85 s constant (tick ${i})`)
    boost = next
  }
  assert.ok(boost < .05*CLIMB.extra,'settled back to the crawl')
})

test('the sprint\'s own climb paces 11.5 to the crawl\'s 7.8',()=>{
  // The crawl's steady schedule has spent its carry by now; the whole
  // extra rides on top, still under the catch's own 14.
  let boost = 0
  for(let i = 0;i < 8*HZ;i++) boost = climbBoost(true,dt,boost)
  const pace = CLIMB.steady+boost
  assert.ok(close(pace,11.5),'the sprint climb settles at 11.5')
  assert.ok(pace < 14,'under the catch\'s own cap')
})

test('the plain run bleeds to the keep it always had',()=>{
  // wallPace without the sprint is the old bleed, tick for tick.
  for(const speed of [8,10.5,14.8,22]){
    const want = Math.max(RUN.keep,speed-(1+.05*speed)*dt)
    assert.ok(close(wallPace(speed,false,dt),want),`the bleed is unchanged at ${speed}`)
  }
  // Under the keep the floor is taken up on the stride too, not jumped.
  assert.ok(close(wallPace(6,false,dt),6+(RUN.keep-6)*dt*6),'a slow start takes the keep up on the stride')
})

test('the sprint holds the run up: 12.5 taken up on the stride',()=>{
  let speed = RUN.keep, jumped = false
  for(let i = 0;i < 5*HZ;i++){
    const next = wallPace(speed,true,dt)
    if(next-speed > (RUN.sprintKeep-speed)*Math.min(1,dt*6)+1e-12) jumped = true
    speed = next
  }
  assert.ok(!jumped,'the floor is approached, never jumped')
  assert.ok(close(speed,RUN.sprintKeep),'the held sprint holds the run at 12.5')
})

test('a sprint arrival stays fast while it is held, then bleeds to the keep',()=>{
  // A fast carry under the held sprint settles at the sprint's own floor,
  // not the plain run's; let go, and the old bleed takes it the rest of
  // the way down to 8.
  let speed = 22
  for(let i = 0;i < 8*HZ;i++) speed = wallPace(speed,true,dt)
  assert.ok(close(speed,RUN.sprintKeep),'the held sprint holds a fast arrival at 12.5')
  for(let i = 0;i < 6*HZ;i++){
    const next = wallPace(speed,false,dt)
    assert.ok(next <= speed,'the release only bleeds')
    assert.ok(next >= RUN.keep-1e-12,'never under the plain keep')
    speed = next
  }
  assert.ok(close(speed,RUN.keep),'back to the plain run\'s 8')
})

test('the floors stand in the order the walls ask: keep, sprint, swing, catch',()=>{
  assert.ok(RUN.keep < RUN.sprintKeep,'the sprint\'s run is faster than the plain run')
  assert.ok(RUN.sprintKeep < RUN.swing,'the swing still brings more than the sprint holds')
  assert.ok(CLIMB.steady+CLIMB.extra > CLIMB.steady+2,'the sprint climb is a real difference, not a nudge')
  assert.ok(CLIMB.steady+CLIMB.extra < 14,'the sprint climb stays under the catch\'s own cap')
})

test('the run-up\'s cycle paces the climb: one stride across the band',()=>{
  // At the crawl's own pace the cycle is the one that shipped; past it
  // the stride turns over faster so the soles track the brick instead of
  // sliding down it.
  assert.ok(close(sprintRate(7.8),2.3),'at the crawl\'s pace the cycle is the one shipped')
  for(const vy of [3,7.8,11.5,14]){
    const stride = vy/sprintRate(vy)
    assert.ok(stride > 2 && stride < 4,`the stride at ${vy} m/s stays a stride (${stride.toFixed(2)} m)`)
  }
  assert.ok(close(sprintRate(2),2.3*.6),'the slow end holds the cycle off the floor')
  assert.ok(close(sprintRate(20),2.3*1.75),'the fast end is capped')
})

test('on the tower, the held sprint climbs past the crawl\'s own pace',()=>{
  // One face, two climbs, the same stick held forward: the sprint's
  // climb paces ~11.5 where the crawl holds its steady 7.8.
  const shapes = [ground,tower(0,-120,60,16,60)]
  const climb = runInput => {
    const motor = createMotor({shapes})
    motor.reset([0,0,-108],Math.PI,0)
    const a = motor.action
    const seen = []
    for(let i = 1;i <= Math.round(5.2*HZ);i++){
      motor.step(i*beat,beat,runInput(i*beat),0,0)
      if(a.mode === 'wall') seen.push({t:i*beat,vy:motor.velocity.y})
    }
    return seen
  }
  const mean = arr => arr.reduce((s,k) => s+k.vy,0)/arr.length
  const sprint = climb(t => ({y:1,run:true})), plain = climb(t => ({y:1}))
  assert.ok(sprint.length > 60,'the sprint never took the wall')
  assert.ok(plain.length > 60,'the crawl never took the wall')
  const late = seen => seen.filter(k => k.t >= 3.5 && k.t <= 5)
  const fast = late(sprint), slow = late(plain)
  assert.ok(fast.length > 40,'the sprint\'s climb did not hold to the window')
  assert.ok(slow.length > 40,'the crawl did not hold to the window')
  const fastMean = mean(fast), slowMean = mean(slow)
  assert.ok(fastMean > 10.6,`the sprint climb paces ${fastMean.toFixed(2)}, want ~11.5`)
  assert.ok(slowMean > 7.4 && slowMean < 8.4,`the crawl paces ${slowMean.toFixed(2)}, want the steady 7.8`)
  assert.ok(fastMean-slowMean > 2.4,`the gap is ${(fastMean-slowMean).toFixed(2)} m/s, want > 2.4`)
})
