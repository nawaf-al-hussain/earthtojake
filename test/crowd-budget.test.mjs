import assert from 'node:assert/strict'
import test from 'node:test'
import {budget,WINDOW,WARM,COST,TIGHT,LATE,TRIAL,HOLD,CALM,WAIT} from '../src/crowd/budget.js'

// Frames on a display of 60 a second: `late` is the share shown twice as
// long, `cost` what the crowd took in each, both by the step in use.
function play(b,clock,seconds,{late=()=>0,cost=()=>.3,usual=1000/60}={}){
  const seen=[]
  let k=clock.frames??0
  for(let i=0;i<seconds*60;i++){
    const tier=b.tier
    const share=late(tier)
    // Evenly spread: every so-many-th frame is late.
    const dropped=share>0&&Math.floor((k+1)*share)>Math.floor(k*share)
    k++
    clock.t+=dropped?usual*2:usual
    b.frame(clock.t,cost(tier))
    seen.push(b.tier)
  }
  clock.frames=k
  return seen
}
const fresh=(more={})=>{
  const clock={t:0}
  const b=budget({lowest:4,start:0,...more})
  // Past the warm-up, on a steady page.
  play(b,clock,WARM/1000+2)
  return {b,clock}
}

test('a steady page with a cheap crowd keeps the fullest step', () => {
  const {b,clock}=fresh()
  play(b,clock,60)
  assert.equal(b.tier,0)
  assert.equal(b.notes.length,0)
})

test('nothing is judged while the city is still coming in', () => {
  const clock={t:0}
  const b=budget({lowest:4,start:0})
  play(b,clock,(WARM/1000-1)/1.4,{cost:()=>COST*3,late:()=>.4})
  assert.ok(clock.t<WARM)
  assert.equal(b.tier,0)
})

test('a crowd that costs too much itself steps down at once, a step a window', () => {
  const {b,clock}=fresh()
  // Each step costs half the one before.
  const seen=play(b,clock,6,{cost:tier=>COST*2.5/2**tier})
  assert.equal(b.tier,2)
  assert.ok(seen.indexOf(1)<=WINDOW*2,'the first step within two windows')
  assert.match(b.notes[0],/cost/)
})

test('where the steps shed little of the cost, a cost over the limit is only tried', () => {
  // A phone: the cost is the same at every step, and so are the frames.
  let {b,clock}=fresh({tried:true})
  let seen=play(b,clock,2+TRIAL+1,{cost:()=>COST*2})
  assert.equal(b.tier,0)
  assert.ok(seen.includes(1),'the step was tried')
  assert.match(b.notes[0],/cost/)
  assert.match(b.notes.at(-1),/undone/)
  // Not tried again for a while, and never stepped down outright.
  const notes=b.notes.length
  play(b,clock,HOLD/1000-TRIAL-4,{cost:()=>COST*2})
  assert.equal(b.notes.length,notes)
  assert.equal(b.tier,0)

  // Where the step does make the frames quicker, it is kept.
  ;({b,clock}=fresh({tried:true}))
  play(b,clock,2+TRIAL+1,{cost:()=>COST*2,late:tier=>tier?0:.05})
  assert.ok(b.tier>=1)
  assert.ok(b.notes.some(n=>/kept -> 1/.test(n)))
})

test('while frames are dropped the crowd may cost less, and sheds until it does', () => {
  const {b,clock}=fresh()
  const cost=tier=>[1,.7,.4,.2,.1][tier]
  // Under the usual budget: nothing moves while the frames are on time.
  play(b,clock,20,{cost})
  assert.equal(b.tier,0)
  // A sixth of the frames late, whatever the crowd does.
  assert.ok(.16>LATE&&cost(1)>TIGHT&&cost(2)<TIGHT)
  play(b,clock,4,{cost,late:()=>.16})
  assert.equal(b.tier,2)
  assert.match(b.notes[0],/late 1\d% cost/)
  // From there it costs little enough, and only tries what else would help.
  play(b,clock,4+TRIAL,{cost,late:()=>.16})
  assert.equal(b.tier,2)
  assert.match(b.notes.at(-1),/undone/)
})

test('a late frame now and then is not a reason', () => {
  const {b,clock}=fresh()
  play(b,clock,40,{cost:()=>1,late:()=>LATE*.6})
  assert.equal(b.tier,0)
  assert.equal(b.notes.length,0)
})

test('a cheap crowd on a page that drops frames tries a lighter step, and keeps it only if it helps', () => {
  // The frames are late because of the crowd: fewer with each step.
  let {b,clock}=fresh()
  let seen=play(b,clock,2+TRIAL+1,{late:tier=>[.2,.1,.02,0,0][tier]})
  assert.equal(b.tier,1)
  assert.match(b.notes.at(-1),/kept/)
  // During the trial it went back and forth.
  assert.ok(seen.includes(0)&&seen.includes(1))
  // And on: the next step helps too, then the frames are on time.
  play(b,clock,2+TRIAL+1,{late:tier=>[.2,.1,.02,0,0][tier]})
  assert.equal(b.tier,2)
  play(b,clock,15,{late:tier=>[.2,.1,.02,0,0][tier]})
  assert.equal(b.tier,2)

  // The frames are late whatever the crowd does: undone, and not tried
  // again for a while.
  ;({b,clock}=fresh())
  play(b,clock,2+TRIAL+1,{late:()=>.2})
  assert.equal(b.tier,0)
  assert.match(b.notes.at(-1),/undone/)
  const notes=b.notes.length
  play(b,clock,HOLD/1000-TRIAL-4,{late:()=>.2})
  assert.equal(b.notes.length,notes)
})

test('a page that slows as a whole tries a lighter step', () => {
  const {b,clock}=fresh()
  // Every frame takes half as long again, on the fullest step only.
  const clockwork=(seconds,tierUsual)=>{
    for(let i=0;i<seconds*60;i++){clock.t+=tierUsual(b.tier);b.frame(clock.t,.3)}
  }
  clockwork(2+TRIAL+1,tier=>tier?1000/60:25)
  assert.equal(b.tier,1)
  assert.match(b.notes[0],/slow/)
})

test('the game shedding detail of its own starts a trial', () => {
  const {b,clock}=fresh()
  b.shed(clock.t)
  assert.equal(b.tier,1)
  assert.ok(b.trial)
  play(b,clock,TRIAL+1)
  // It made no difference, so it is undone.
  assert.equal(b.tier,0)
})

test('it climbs back when the frames are calm, and waits longer each time a climb is undone', () => {
  const {b,clock}=fresh()
  const heavy={cost:tier=>tier?.3:COST*1.5}
  play(b,clock,3,heavy)
  assert.equal(b.tier,1)
  assert.equal(b.wait,WAIT)
  // Calm: back up after the wait.
  const calm=play(b,clock,WAIT/1000+CALM+2)
  assert.equal(b.tier,0)
  assert.ok(calm.indexOf(0)>=CALM*WINDOW)
  // It still cannot be held: down again, and the next climb waits twice
  // as long.
  play(b,clock,3,heavy)
  assert.equal(b.tier,1)
  assert.equal(b.wait,WAIT*2)
  play(b,clock,WAIT/1000+CALM+2)
  assert.equal(b.tier,1)
  play(b,clock,WAIT/1000+2)
  assert.equal(b.tier,0)
})

test('it does not climb while frames are dropped', () => {
  const {b,clock}=fresh()
  play(b,clock,3,{cost:tier=>tier?.3:COST*1.5})
  assert.equal(b.tier,1)
  play(b,clock,WAIT/1000+CALM+30,{late:()=>LATE*.7})
  assert.equal(b.tier,1)
})

test('a stall is not the frame rate', () => {
  const {b,clock}=fresh()
  // A hitch of a tenth of a second every second, the rest on time.
  for(let i=0;i<60*30;i++){clock.t+=i%60===0?100:1000/60;b.frame(clock.t,1)}
  assert.equal(b.tier,0)
  assert.equal(b.notes.length,0)
})

test('a pinned step never moves, and the floor is the fullest it climbs to', () => {
  const clock={t:0}
  const pinned=budget({lowest:4,pinned:0,start:0})
  play(pinned,clock,WARM/1000+20,{cost:()=>COST*4,late:()=>.3})
  assert.equal(pinned.tier,0)
  pinned.shed(clock.t)
  assert.equal(pinned.tier,0)

  const low=fresh({floor:1})
  assert.equal(low.b.tier,1)
  play(low.b,low.clock,WAIT/1000+CALM+30)
  assert.equal(low.b.tier,1)
})

test('nothing lighter to draw, nothing shed', () => {
  const clock={t:0}
  const b=budget({lowest:4,start:0,lighter:()=>-1})
  play(b,clock,WARM/1000+20,{cost:()=>COST*2,late:()=>.3})
  assert.equal(b.tier,0)
})

test('a pause that falls inside the crowd\'s work is not its cost', () => {
  const {b,clock}=fresh()
  // Three frames in each second took forty times as long, as when
  // something else stopped the page; the rest are cheap.
  let k=0
  play(b,clock,30,{cost:()=>k++%20===0?COST*40:.3})
  assert.equal(b.tier,0)
  assert.equal(b.notes.length,0)
  // A crowd that is dear in every frame is another matter.
  play(b,clock,3,{cost:()=>COST*1.2})
  assert.ok(b.tier>0)
  assert.match(b.notes[0],/cost/)
})

test('at its lightest, a crowd the game is quicker without leaves', () => {
  let gone=0
  const {b,clock}=fresh({none:5,gone:()=>gone++})
  // Every step drawn makes a frame in four late; drawing none, none is.
  play(b,clock,60,{late:tier=>tier<5?.25:0,cost:tier=>tier<5?COST*2:0})
  assert.equal(b.tier,5)
  assert.equal(gone,1)
  assert.ok(b.gone)
  assert.match(b.notes.at(-1),/gone -> 5/)
  // And it stays gone, whatever the frames do after.
  play(b,clock,30)
  assert.equal(b.tier,5)
  assert.equal(gone,1)
})

test('at its lightest, a crowd that is not the cause stays', () => {
  let gone=0
  const {b,clock}=fresh({none:5,gone:()=>gone++})
  // Late frames whatever the crowd draws, even nothing.
  play(b,clock,90,{late:()=>.25,cost:tier=>tier<5?COST*2:0})
  assert.equal(gone,0)
  assert.equal(b.gone,false)
  assert.ok(b.tier<=4)
  assert.ok(b.notes.some(n=>/undone -> 4/.test(n)),'the guest trial was undone')
})

test('without a step that draws nothing, the crowd never leaves', () => {
  const {b,clock}=fresh()
  play(b,clock,60,{late:tier=>.25,cost:()=>COST*2})
  assert.equal(b.tier,4)
  assert.equal(b.gone,false)
})

test('a crowd that starts lighter climbs to the floor when the frames are calm', () => {
  const {b,clock}=fresh({from:3})
  assert.equal(b.tier,3)
  const seen=play(b,clock,3*(CALM+2))
  assert.equal(b.tier,0)
  // One step at a time.
  for(let i=1;i<seen.length;i++)assert.ok(seen[i-1]-seen[i]<=1)
})

test('the start is never fuller than the floor nor lighter than the lowest', () => {
  assert.equal(fresh({floor:2,from:0}).b.tier,2)
  assert.equal(fresh({from:7}).b.tier,4)
  assert.equal(fresh({from:3,pinned:1}).b.tier,1)
})
