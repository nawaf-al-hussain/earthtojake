import assert from 'node:assert/strict'
import test from 'node:test'
import {createQuality,createGovernor,resolution,levels,efforts,arrival} from '../src/quality.js'

// A device model: milliseconds of main-thread work, of GPU work that does
// not depend on resolution, and of fill at full scale on the full level.
// Cheaper levels cut part of each. rate caps the display (30 in low power).
// share is the part of the main-thread work that shorter detail and crowd
// distances remove.
// streams, when given, is the clock time until which a streamed world is
// arriving; until then its arrival costs stream milliseconds of main-thread
// work and as many of GPU work a frame. told: the governor is told of it;
// waits: its steps wait for it. stall: every `every` frames one takes `ms`
// milliseconds more, as an upload or a collection would. other: milliseconds
// a frame that nothing the governor does shortens (a compositor, another
// tab), varying by up to `jitter` of itself from one second to the next.
function device({cpu=3,fixed=3,fill=8,rate=60,noise=.02,tier='high',mode='auto',lowest=.6,share=0,busy=false,
  streams,stream=0,told=streams!==undefined,waits=true,climbs=false,still=false,stall=null,other=0,jitter=0}){
  const quality=createQuality({tier,mode})
  let clock=0,seed=7,until=streams??0,frames=0,drift=1,second=0
  const arriving=told?()=>clock<until:undefined
  const governor=createGovernor(quality,{now:()=>clock*1000,arriving,waits,climbs,still})
  governor.fit(lowest)
  const random=()=>(seed=(seed*16807)%2147483647)/2147483647
  const log=[],stamps=[]
  let resizes=0,changes=0
  quality.on(()=>changes++)
  function run(seconds,load=1){
    const end=clock+seconds
    while(clock<end){
      const relief=1-.12*quality.level
      const main=cpu*(1-share+share*efforts[quality.effort])*(busy?load:1)
      const extra=clock<until?stream:0
      const work=(main+extra)*(quality.level>1?.85:1)+load*(fixed*relief+fill*relief*quality.scale**2)+extra
      const late=stall&&++frames%stall.every===0?stall.ms:0
      if(jitter&&clock>=second){second=Math.floor(clock)+1;drift=1+jitter*(random()-.5)}
      const dt=(Math.max(1000/rate,work,other*drift)*(1+noise*(random()-.5))+late)/1000
      clock+=dt
      if(governor.frame(dt,main+extra)){resizes++;stamps.push(clock)}
      log.push({t:clock,fps:1/dt,level:quality.level,scale:quality.scale,effort:quality.effort})
    }
  }
  const tail=seconds=>log.filter(x=>x.t>clock-seconds)
  const mean=(list,key)=>list.reduce((sum,x)=>sum+x[key],0)/list.length
  return {quality,governor,run,tail,mean,log,stamps,get resizes(){return resizes},get changes(){return changes},
    settle(){resizes=changes=0},stream(seconds){until=clock+seconds},get clock(){return clock}}
}

test('a fast device stays at full quality and never resizes',()=>{
  const d=device({cpu:2,fixed:2,fill:5})
  d.run(60)
  assert.equal(d.quality.level,0)
  assert.equal(d.quality.scale,1)
  assert.equal(d.resizes,0)
})

test('a fill-bound device trades resolution, then features, for frame rate',()=>{
  const d=device({cpu:3,fixed:4,fill:30})
  d.run(40)
  const fps=d.mean(d.tail(10),'fps')
  assert(fps>44,'settled at '+fps.toFixed(1)+' fps')
  assert(d.quality.scale<.8||d.quality.level>0)
  d.settle()
  d.run(120)
  assert(d.resizes<=10,'kept resizing: '+d.resizes)
  assert(d.changes<=6,'kept switching levels: '+d.changes)
})

test('a display capped at 30 Hz is given full quality back',()=>{
  const d=device({cpu:2,fixed:2,fill:6,rate:30})
  d.run(60)
  assert.equal(d.quality.level,0)
  assert.equal(d.quality.scale,1)
  assert(Math.abs(d.governor.peak-30)<2)
  d.settle()
  d.run(60)
  assert.equal(d.resizes,0)
})

test('a frame bound by the main thread keeps its resolution',()=>{
  const d=device({cpu:26,fixed:2,fill:3})
  d.run(60)
  assert(d.quality.scale>.95,'scale '+d.quality.scale)
  d.settle()
  d.run(60)
  assert(d.resizes<=2&&d.changes<=2)
})

test('a phone-class device starts lean and can go bare, not above lean',()=>{
  const d=device({tier:'low',cpu:5,fixed:6,fill:22,lowest:.625})
  assert.equal(d.quality.name,'lean')
  d.run(40)
  assert(d.quality.level>=2)
  assert(d.quality.scale<.9)
  const slow=d.mean(d.tail(10),'fps')
  // The best it can do is below the goal. It must settle there, close to
  // its best rate, instead of hunting.
  d.settle()
  d.run(120)
  assert(d.resizes<=10,'kept resizing: '+d.resizes)
  assert(d.mean(d.tail(20),'fps')>slow*.88)
})

test('quality comes back after a heavy stretch, with growing patience',()=>{
  const d=device({cpu:3,fixed:3,fill:9})
  d.run(10)
  assert.equal(d.quality.scale,1)
  d.run(20,2.6)
  assert(d.quality.scale<1||d.quality.level>0)
  d.run(90)
  assert.equal(d.quality.level,0)
  assert.equal(d.quality.scale,1)
})

test('a level that cannot hold is retried less and less often',()=>{
  // Holds 60 at the bottom of a level and misses the goal one step up.
  const d=device({cpu:3,fixed:3,fill:18.5,noise:.01})
  d.run(30)
  d.settle()
  d.run(300)
  assert(d.resizes<=16,'resized '+d.resizes+' times in five minutes')
})

test('fixed modes pin the level and the pixel budget',()=>{
  const high=createQuality({tier:'low',mode:'high'})
  assert.equal(high.name,'full')
  assert.equal(high.setLevel(3),false)
  assert.equal(high.level,0)
  const low=createQuality({tier:'high',mode:'low'})
  assert.equal(low.name,'bare')
  const phone=resolution(createQuality({tier:'low'}),390,844,3)
  assert(Math.abs(phone.nominal**2*390*844-1100000)<2)
  assert(Math.abs((phone.nominal*phone.lowest)**2*390*844-430000)<2)
  const desk=resolution(createQuality({tier:'high'}),1920,1080,1)
  assert.equal(desk.nominal,1)
  assert(Math.abs(desk.lowest**2*1920*1080-695000)<2)
  let seen=0
  low.on(q=>{seen++;assert.equal(q.mode,'auto')})
  low.setMode('auto')
  assert.equal(seen,1)
  assert.equal(low.level,3)
  assert.deepEqual(levels.map(l=>l.name),['full','trim','lean','bare'])
})

test('a device bound by its main thread sheds detail and keeps its shading',()=>{
  const d=device({cpu:24,fixed:2,fill:3,share:.6,busy:true})
  d.run(60)
  assert.equal(d.quality.level,0,'level '+d.quality.level)
  assert(d.quality.scale>.95,'scale '+d.quality.scale)
  assert(d.quality.effort>0,'effort')
  assert(d.quality.detail<1&&d.quality.crowd<1)
  // Once the load eases, the detail comes back.
  d.run(120,.5)
  assert.equal(d.quality.effort,0)
  assert.equal(d.quality.detail,1)
})

test('High keeps full detail, and Low may shed it',()=>{
  const high=createQuality({mode:'high'})
  assert.equal(high.setEffort(2),false)
  const low=createQuality({mode:'low'})
  assert.equal(low.setEffort(2),true)
  assert.equal(low.detail,levels[3].detail*efforts[2])
  low.setMode('high')
  assert.equal(low.effort,0)
  assert.equal(low.detail,levels[0].detail)
})

test('a held effort stays put for measurements',()=>{
  const q=createQuality({tier:'low',hold:2})
  assert.equal(q.effort,2)
  assert.equal(q.setEffort(0),false)
  assert.equal(q.detail,levels[q.level].detail*efforts[2])
})

test('a world still arriving moves no phone\'s scale; the step it needs comes once it is quiet',()=>{
  // Needs fewer pixels from the start, and the world arrives for 8 s.
  const d=device({tier:'low',cpu:5,fixed:6,fill:22,lowest:.625,streams:8})
  d.run(8)
  assert.equal(d.resizes,0)
  assert.equal(d.quality.scale,1)
  assert.equal(d.quality.name,'lean')
  d.run(6)
  assert(d.resizes>0,'no step once quiet')
  assert(d.stamps[0]>=8+arrival.quiet,'stepped at '+d.stamps[0].toFixed(2)+' s')
  assert(d.stamps[0]<8+arrival.quiet+2.5,'late: '+d.stamps[0].toFixed(2)+' s')
  // Then it settles as it would have.
  d.run(40)
  assert(d.quality.scale<.9)
})

test('a dip that only the arrival causes costs no resize',()=>{
  // 60 fps at full scale; the world arrives for 9 s, below the goal.
  const dip={tier:'low',cpu:3,fixed:3,fill:9,lowest:.625,streams:0,stream:6}
  const play=d=>{d.run(3);d.stream(9);d.run(9);d.run(48);return d}
  assert(play(device({...dip,told:false})).resizes>0,'the dip resizes an untold governor')
  const d=device(dip)
  d.run(3)
  assert(d.mean(d.tail(2),'fps')>57)
  d.stream(9)
  d.run(9)
  assert(d.mean(d.tail(8),'fps')<50,'no dip: '+d.mean(d.tail(8),'fps').toFixed(1))
  d.run(48)
  assert.equal(d.resizes,0)
  assert.equal(d.quality.scale,1)
  assert(d.mean(d.tail(10),'fps')>57)
})

test('a step down asked for long enough is taken while the world arrives, a step at a time',()=>{
  const d=device({tier:'low',cpu:5,fixed:6,fill:22,lowest:.625,streams:1e9})
  d.run(45)
  assert(d.resizes>=2,'resized '+d.resizes+' times')
  assert(d.stamps[0]>=arrival.most,'first step at '+d.stamps[0].toFixed(2)+' s')
  for(let i=1;i<d.stamps.length;i++)
    assert(d.stamps[i]-d.stamps[i-1]>=arrival.most,'steps '+(d.stamps[i]-d.stamps[i-1]).toFixed(2)+' s apart')
  assert(d.quality.scale<1)
})

test('a governor told nothing is arriving is the governor told nothing',()=>{
  for(const spec of [{cpu:3,fixed:4,fill:30},{tier:'low',cpu:5,fixed:6,fill:22,lowest:.625},{cpu:24,fixed:2,fill:3,share:.6,busy:true}]){
    const plain=device(spec),told=device({...spec,streams:0})
    plain.run(90);told.run(90)
    assert.deepEqual(told.log,plain.log)
  }
})

test('stalls cost no resolution: a steady 60 with an upload\'s long frame three times a second',()=>{
  const d=device({cpu:3,fixed:3,fill:8,stall:{every:20,ms:140}})
  d.run(60)
  assert(d.tail(10).length/10<50,'no stalls to ignore')
  assert.equal(d.quality.level,0)
  assert.equal(d.quality.scale,1)
  assert.equal(d.resizes,0)
})

test('a descent that buys nothing goes back to where it began, however noisy the windows',()=>{
  // Each frame waits 24 to 28 ms on something no level or scale changes,
  // by a different amount each second.
  const d=device({cpu:3,fixed:3,fill:8,other:26,jitter:.15})
  d.run(90)
  assert.equal(d.quality.level,0)
  assert(d.quality.scale>.99,'left at scale '+d.quality.scale.toFixed(2))
  d.settle()
  d.run(120)
  assert(d.resizes<=4,'kept resizing: '+d.resizes)
})

test('on the full tier an arriving world holds no step a fill-bound device needs',()=>{
  const spec={cpu:3,fixed:4,fill:30}
  const plain=device(spec),told=device({...spec,streams:1e9,waits:false})
  plain.run(20);told.run(20)
  assert(told.stamps.length>=2)
  assert.deepEqual(told.stamps.slice(0,2),plain.stamps.slice(0,2))
  assert(told.quality.scale<.8||told.quality.level>0)
})

test('quality climbs back through stalls once the heavy stretch is over',()=>{
  const d=device({cpu:3,fixed:3,fill:9,stall:{every:25,ms:120}})
  d.run(10)
  d.run(20,2.6)
  assert(d.quality.scale<1||d.quality.level>0)
  d.run(120)
  assert.equal(d.quality.level,0)
  assert.equal(d.quality.scale,1)
})

test('a fast desktop started low climbs while the world still arrives, only when asked to',()=>{
  const run=climbs=>{
    const d=device({cpu:3,fixed:3,fill:6,streams:1e9,waits:false,climbs})
    d.quality.setLevel(3)
    d.quality.scale=.6
    d.run(60)
    return d
  }
  const held=run(false),climbed=run(true)
  assert.equal(held.quality.level,3,'without climbs it waits for the world')
  assert.equal(climbed.quality.level,0)
  assert.equal(climbed.quality.scale,1)
  // One step at a time: never two in under five seconds.
  const steps=[]
  for(let i=1;i<climbed.log.length;i++){const a=climbed.log[i-1],b=climbed.log[i];if(a.level!==b.level||a.scale!==b.scale)steps.push(b.t)}
  for(let i=1;i<steps.length;i++)assert(steps[i]-steps[i-1]>=5,'steps '+steps.join())
})

test('told to keep still, the governor resizes nothing and still sheds main-thread effort',()=>{
  // A card that sets the frame, as in the test of the trade above: nothing moves.
  const fill=device({cpu:3,fixed:4,fill:30,still:true})
  fill.run(120)
  assert.deepEqual([fill.quality.level,fill.quality.scale,fill.quality.effort,fill.resizes,fill.changes],[0,1,0,0,0])
  // The same on the light tier, from a start below the top, fast or slow: it climbs no more than it sheds.
  for(const load of [{cpu:2,fixed:2,fill:4},{cpu:3,fixed:6,fill:40}]){
    const d=device({...load,tier:'low',still:true})
    d.quality.setLevel(3)
    d.quality.scale=.7
    d.settle()
    d.run(120)
    assert.deepEqual([d.quality.level,d.quality.scale,d.resizes],[3,.7,0],JSON.stringify(load))
  }
  // A main thread that sets the frame sheds its effort, which resizes nothing, and gets it back.
  const busy=device({cpu:30,fixed:2,fill:4,share:.6,busy:true,still:true})
  busy.run(60)
  assert(busy.quality.effort>0,'effort shed')
  assert.deepEqual([busy.quality.level,busy.quality.scale,busy.resizes],[0,1,0])
  busy.run(120,.3)
  assert.equal(busy.quality.effort,0,'and back')
  assert.equal(busy.resizes,0)
  // A canvas of another size still fits the scale to its own lowest.
  const turned=device({cpu:2,fixed:2,fill:4,tier:'low',still:true})
  turned.quality.setLevel(3)
  turned.quality.scale=.5
  turned.governor.fit(.9)
  assert(turned.quality.scale>.5)
})

test('a still governor let go climbs from the plainest step, and not before',()=>{
  // A fast phone started at the bottom of the light tier: full rate there, and at the top.
  const d=device({cpu:2,fixed:2,fill:4,tier:'low',still:true})
  const [,last]=d.quality.range
  d.quality.setLevel(last)
  d.quality.scale=.6
  d.settle()
  d.run(60)
  assert.deepEqual([d.quality.level,d.quality.scale,d.resizes],[last,.6,0])
  d.governor.free()
  d.run(4)
  assert.equal(d.resizes,0,'the first step up waits for its good windows')
  d.run(116)
  assert.deepEqual([d.quality.level,d.quality.scale],[d.quality.range[0],1])
  assert(d.resizes>=3&&d.resizes<=12,'a step at a time: '+d.resizes)
  assert(d.mean(d.tail(10),'fps')>55)
  // A phone that cannot hold more than the bottom stays there once let go.
  const slow=device({cpu:3,fixed:9,fill:60,tier:'low',still:true})
  slow.quality.setLevel(last)
  slow.quality.scale=.6
  slow.run(60)
  slow.governor.free()
  slow.settle()
  slow.run(120)
  assert.equal(slow.quality.level,last)
  assert(slow.quality.scale<=.6+1e-9)
  // While the city arrives, a phone let go waits for a quiet moment, as ever.
  const busy=device({cpu:2,fixed:2,fill:4,tier:'low',still:true,streams:1e9})
  busy.quality.setLevel(last)
  busy.quality.scale=.6
  busy.run(30)
  busy.governor.free()
  busy.settle()
  busy.run(60)
  assert.equal(busy.resizes,0)
  busy.stream(0)
  busy.run(30)
  assert(busy.resizes>0,'and climbs once it has arrived')
})
