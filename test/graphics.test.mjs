import assert from 'node:assert/strict'
import test from 'node:test'
import {budgets,levels,resolution} from '../src/quality.js'

// A browser for graphics(): storage, the pointer, memory and page events.
function browser({coarse=false,memory=8,saved={},session={}}={}){
  const store=data=>({
    data,
    getItem:k=>Object.hasOwn(data,k)?data[k]:null,
    setItem:(k,v)=>{data[k]=String(v)},
    removeItem:k=>{delete data[k]}
  })
  const listeners={}
  const timers=[]
  Object.assign(globalThis,{
    localStorage:store({...saved}),
    sessionStorage:store({...session}),
    matchMedia:q=>({matches:q==='(pointer:coarse)'&&coarse}),
    devicePixelRatio:coarse?3:1,
    addEventListener:(type,fn)=>{(listeners[type]??=[]).push(fn)},
    setTimeout:(fn,ms)=>{timers.push({fn,ms});return timers.length},
    clearTimeout:id=>{if(timers[id-1])timers[id-1].fn=null}
  })
  Object.defineProperty(globalThis,'navigator',{value:{deviceMemory:memory},configurable:true})
  return {
    saved:()=>globalThis.localStorage.data,
    fire:(type,event={})=>{for(const fn of listeners[type]??[])fn(event)},
    // Run every timer due within ms.
    wait:ms=>{for(const t of timers.splice(0))if(t.ms<=ms)t.fn?.();else timers.push(t)}
  }
}
const {graphics,returns}=await import('../src/graphics.js')
const open=(query='',proof=false,options)=>graphics(new URLSearchParams(query),proof,options)
// A mark that an older build left at each load, to open the load after a
// killed one lighter.
const mark=(ago,step=0)=>JSON.stringify({at:Date.now()-ago,step})

// A page the browser killed is followed by one at the same settings: the
// device's own, the saved choice as it was, every time.
test('a page after one the browser killed opens as any other',()=>{
  for(const coarse of [false,true])for(const saved of ['high','low',undefined])for(const left of [undefined,mark(5e3),mark(5e3,1),mark(5e3,2)]){
    const keep={...(saved?{'swing-quality':saved}:{}),...(left?{'swing-loading':left}:{})}
    browser({coarse})
    const first=open()
    const b=browser({coarse,saved:keep})
    const g=open()
    const who=JSON.stringify({coarse,saved,left})
    assert.equal(g.low,first.low||saved==='low',who)
    assert.equal(g.quality.mode,saved??'auto',who)
    assert.equal(g.quality.tier,coarse||saved==='low'?'low':'high',who)
    assert.equal(g.quality.budget.most,open().quality.budget.most,who)
    assert.equal(b.saved()['swing-quality'],saved,'the saved choice stays '+who)
    assert.equal(g.step,undefined)
  }
  // And a page leaves no mark of its own, when it opens or once it plays.
  const b=browser()
  open()
  assert.deepEqual(Object.keys(b.saved()),[])
  b.fire('pagehide')
  assert.deepEqual(Object.keys(b.saved()),[])
})

test('a capture build leaves storage alone',()=>{
  const b=browser({coarse:true,saved:{'swing-quality':'high'}})
  const g=open('quality=high',true,{capPhoneHigh:true})
  assert.equal(g.low,false)
  assert.equal(g.quality.mode,'high')
  assert.equal(g.quality.samples,levels[0].samples)
  assert.equal(g.quality.budget,budgets.high)
  assert.deepEqual(b.saved(),{'swing-quality':'high'})
})

test('in Manhattan a phone\'s High keeps to the light tier\'s pixels and samples',()=>{
  browser({coarse:true})
  const g=open('quality=high',false,{capPhoneHigh:true})
  assert.equal(g.quality.mode,'high')
  assert.equal(g.quality.name,'full')
  assert.equal(g.quality.samples,0)
  assert.equal(g.quality.budget.most,budgets.low.most)
  const capped=resolution(g.quality,390,844,3).nominal
  browser({coarse:true})
  const auto=open('',false,{capPhoneHigh:true})
  assert.equal(resolution(auto.quality,390,844,3).nominal,capped)
  // Changing the mode in the pause menu keeps the cap.
  auto.cycle()
  assert.equal(auto.quality.mode,'high')
  assert.equal(auto.quality.samples,0)
  assert.equal(auto.quality.budget.most,budgets.low.most)
  // Auto and Low on the phone are as before.
  auto.cycle()
  assert.equal(auto.quality.budget,budgets.low)
})

test('Sunset City\'s High, and High on a desktop, are as before',()=>{
  browser({coarse:true})
  const phone=open('quality=high',false,{capPhoneHigh:false})
  assert.equal(phone.quality.samples,levels[0].samples)
  assert.equal(phone.quality.budget,budgets.high)
  browser({coarse:true})
  const plain=open('quality=high')
  assert.equal(plain.quality.samples,levels[0].samples)
  assert.equal(plain.quality.budget,budgets.high)
  browser()
  const desk=open('quality=high',false,{capPhoneHigh:true})
  assert.equal(desk.quality.samples,levels[0].samples)
  assert.equal(desk.quality.budget,budgets.high)
})

test('on the light tier the render scale waits for a streamed world; a desktop asks but does not wait',()=>{
  // Slow frames, 20 a second, for twelve seconds of frame time.
  const play=(g,arriving)=>{
    let resized=0,asked=0
    const pace=g.pace(null,()=>{resized++},()=>{asked++;return arriving()})
    for(let i=0;i<240;i++)pace.frame(.05,5,i*50)
    return {resized,asked}
  }
  browser({coarse:true})
  const phone=play(open('',false,{capPhoneHigh:true}),()=>true)
  assert.equal(phone.resized,0)
  assert.equal(phone.asked,240)
  browser({coarse:true})
  assert(play(open('',false,{capPhoneHigh:true}),()=>false).resized>0,'a quiet world')
  browser()
  const desk=play(open('',false,{capPhoneHigh:true}),()=>true)
  assert(desk.resized>0)
  assert.equal(desk.asked,240)
})

test('with climb, Auto keeps the step it settled on and starts there next time; without, as before',()=>{
  // A card that sets the frame (28 a second at full), nothing arriving:
  // the governor sheds to its goal, holds, and the held step is kept.
  const play=(g,seconds=60)=>{
    const pace=g.pace(null,()=>{},()=>false)
    pace.size(1280,720)
    for(let t=0;t<seconds;){
      const q=g.quality,dt=.008+.027*q.scale**2*[1,.88,.75,.65][q.level]
      pace.frame(dt,5,t*1000)
      t+=dt
    }
    return g.quality
  }
  // Each visit ends as a page closed.
  const visit=(b,query)=>{const g=open(query,false,{city:'manhattan'});b.fire('pagehide');return g}
  const b=browser()
  const plain=play(visit(b,''))
  assert.equal(b.saved()['swing-settled'],undefined,'nothing kept without climb')
  assert.equal(visit(b,'').quality.scale,1)
  assert.ok(plain.scale<1)

  const c=browser()
  const first=play(visit(c,'climb=kept'))
  const k=JSON.parse(c.saved()['swing-settled'])['manhattan:high']
  assert.deepEqual([k.level,k.scale,k.effort],[first.level,Math.round(first.scale*1000)/1000,0])
  const again=visit(c,'climb=kept').quality
  assert.deepEqual([again.level,again.scale,again.effort],[k.level,k.scale,k.effort])
  // Another city, or Auto off, starts as before.
  c.fire('pagehide')
  assert.equal(open('climb=kept',false,{city:'sunset'}).quality.scale,1)
  c.fire('pagehide')
  assert.equal(visit(c,'climb=kept&quality=high').quality.scale,1)
  assert.equal(visit(c,'').quality.scale,1)
})

// A first view that takes 40 ms to draw: far over a 50 fps budget. The
// measure's result, or null where Auto does not choose its start.
function view(g,w=390,h=844){
  let t=0
  const now=performance.now
  performance.now=()=>t
  try{return g.measure(()=>{t+=10},{readPixels:()=>{t+=40},RGBA:0,UNSIGNED_BYTE:0},w,h)}
  finally{performance.now=now}
}
// Frames whose time follows the scale and level, as on a card that sets it.
function play(g,seconds,arriving=()=>false){
  const pace=g.pace(null,()=>{},arriving)
  pace.size(390,844)
  for(let t=0;t<seconds;){
    const q=g.quality,dt=.008+.03*q.scale**2*[1,.88,.75,.65][q.level]
    pace.frame(dt,5,t*1000)
    t+=dt
  }
}

test('Auto chooses its own start on a phone or tablet, an iPad that calls itself a Mac included',()=>{
  for(const shape of [{coarse:true},{coarse:true,memory:undefined}]){
    browser(shape)
    const g=open('',false,{city:'manhattan'})
    assert.equal(g.started,null)
    const before=[g.quality.level,g.quality.scale]
    assert.ok(view(g),'it measures')
    assert.ok(g.quality.level>before[0]||g.quality.scale<before[1],'and starts lower')
    assert.equal(g.started,'lower')
  }
})

test('a desktop, a touch-screen laptop with a mouse, a chosen level and climb=off start as before',()=>{
  const cases=[[{},''],[{coarse:false,memory:16},''],[{coarse:true},'quality=high'],[{coarse:true},'quality=low'],[{coarse:true},'climb=off']]
  for(const [shape,query] of cases){
    const b=browser(shape)
    const plain=open(query,false,{city:'manhattan'})
    const level=plain.quality.level,scale=plain.quality.scale
    b.fire('pagehide')
    const g=open(query,false,{city:'manhattan'})
    assert.equal(view(g),null,query)
    assert.deepEqual([g.quality.level,g.quality.scale],[level,scale],query)
    assert.equal(g.started,null)
    play(g,60)
    assert.equal(b.saved()['swing-settled'],undefined,'nothing kept: '+query)
  }
  // A phone's measure that finds room leaves the top.
  browser({coarse:true})
  const fast=open('',false,{city:'manhattan'})
  let t=0
  const now=performance.now
  performance.now=()=>t
  try{fast.measure(()=>{t+=1},{readPixels:()=>{t+=2},RGBA:0,UNSIGNED_BYTE:0},390,844)}finally{performance.now=now}
  assert.equal(fast.started,'top')
  assert.equal(fast.quality.scale,1)
})

test('a phone keeps the step it settles on once the world has arrived, and starts there next time',()=>{
  const b=browser({coarse:true})
  const g=open('',false,{city:'manhattan'})
  view(g)
  // A world that keeps arriving keeps nothing: the start was never free to climb.
  play(g,60,()=>true)
  assert.equal(b.saved()['swing-settled'],undefined)
  play(g,90)
  const k=JSON.parse(b.saved()['swing-settled'])['manhattan:low']
  assert.deepEqual([k.level,k.scale],[g.quality.level,Math.round(g.quality.scale*1000)/1000])
  b.fire('pagehide')
  const next=open('',false,{city:'manhattan'})
  assert.equal(next.started,'kept')
  assert.equal(view(next),null,'no measure over a kept step')
  assert.deepEqual([next.quality.level,next.quality.scale],[k.level,k.scale])
})

// The page after this one, closed or reloaded, not killed.
const next=b=>{b.fire('pagehide');return open()}

test('a page reloads by itself after a loss a bounded number of times',()=>{
  const real=Date.now
  let now=real()
  Date.now=()=>now
  try{
    // While loading: once, then the button, until the window has passed.
    let b=browser()
    assert.equal(open().lost(),true)
    now+=20e3
    const second=next(b)
    assert.equal(second.low,false)
    assert.equal(second.lost(),false)
    now+=returns.window
    assert.equal(next(b).lost(),true)
    // In play: two within the window.
    b=browser({coarse:true})
    for(const may of [true,true,false,false]){
      assert.equal(next(b).lost({playing:true}),may)
      now+=60e3
    }
    // A loss while loading after one in play waits for the button.
    b=browser()
    assert.equal(open().lost({playing:true}),true)
    assert.equal(next(b).lost(),false)
    // A load after a killed one is reloaded for a loss as any other.
    browser({saved:{'swing-loading':JSON.stringify({at:now-5e3,step:0})}})
    const g=open()
    assert.equal(g.lost(),true)
  }finally{Date.now=real}
})

test('a page after a loss in its tab opens at the same settings, however many',()=>{
  for(const coarse of [false,true])for(const saved of ['high','auto',undefined]){
    const b=browser({coarse,saved:saved?{'swing-quality':saved}:{}})
    const first=open()
    const pages=[first]
    for(let k=0;k<3;k++){
      pages.at(-1).lost({playing:true})
      pages.push(next(b))
    }
    for(const g of pages){
      assert.equal(g.low,first.low)
      assert.equal(g.quality.mode,first.quality.mode)
      assert.equal(g.quality.tier,first.quality.tier)
      assert.deepEqual(g.quality.budget,first.quality.budget)
      assert.equal(g.quality.samples,first.quality.samples)
      assert.equal(g.nominal(1024,768),first.nominal(1024,768))
    }
    assert.equal(b.saved()['swing-quality'],saved,'The saved choice stays')
  }
})

test('the first page after a loss knows what it ended, once',()=>{
  browser()
  assert.equal(open().returned,null)
  assert.equal(open().before,false)
  open().lost({playing:true,run:true})
  assert.equal(open().before,true)
  open().lost({playing:true,run:true})
  assert.deepEqual(open().returned,{run:true,maker:false})
  assert.equal(open().returned,null)
  open().lost({playing:true,maker:true})
  assert.deepEqual(open().returned,{run:false,maker:true})
  // A tab an older page marked opens as any other.
  browser({session:{'swing-lost':'1'}})
  assert.equal(open().low,false)
  assert.equal(open().before,true)
  assert.equal(open().returned,null)
  assert.equal(open().lost({playing:true}),true)
})

test('where nothing can be stored, a loss waits for the button',()=>{
  browser()
  const g=open()
  globalThis.sessionStorage={getItem(){throw 0},setItem(){throw 0},removeItem(){throw 0}}
  assert.equal(g.lost({playing:true}),false)
})

test('a page refused a context waits out what is left of the pause, however often it is opened',()=>{
  const real=Date.now
  let now=real(),b=browser()
  Date.now=()=>now
  try{
    let g=open()
    assert.equal(g.pause,returns.blocked,'No loss known')
    g.lost({playing:true})
    now+=7e3
    g=next(b)
    assert.equal(g.pause,returns.blocked-7e3)
    now+=60e3
    assert.equal(next(b).pause,returns.blocked-67e3,'Opened again')
    assert.equal(g.pause,returns.blocked-67e3)
    now+=60e3
    assert.equal(next(b).pause,returns.blocked,'Over, and refused still: another loss than this tab\'s')
  }finally{Date.now=real}
})

test('reloads of every kind share one count in a tab',()=>{
  const real=Date.now
  let now=real(),b=browser()
  Date.now=()=>now
  try{
    // Lost in play and back, then kept from drawing and loaded again: that is
    // both, whatever comes next.
    let g=open()
    assert.equal(g.lost({playing:true}),true)
    assert.equal(g.reload(),true)
    now+=60e3
    g=next(b)
    assert.deepEqual(g.returned,{run:false,maker:false})
    assert.equal(g.spare,true)
    now+=returns.blocked
    assert.equal(g.reload(),true)
    g=next(b)
    assert.equal(g.spare,false)
    assert.equal(g.reload(),false)
    assert.equal(g.lost({playing:true}),false)
    assert.equal(next(b).spare,false,'A loss keeps the count')
    now+=returns.window
    assert.equal(next(b).spare,true)
    // Two after a block leave none for a loss.
    b=browser()
    assert.equal(open().reload(),true)
    assert.equal(next(b).reload(),true)
    assert.equal(next(b).lost({playing:true}),false)
    // Where it cannot be counted, never.
    globalThis.sessionStorage={getItem(){throw 0},setItem(){throw 0},removeItem(){throw 0}}
    assert.equal(open().reload(),false)
  }finally{Date.now=real}
})

test('only the light tier of a phone or tablet gets the city a piece at a time',()=>{
  const none=new URLSearchParams()
  browser({coarse:true})
  assert.equal(graphics(none,null).portions,true)
  for(const b of [{},{memory:4},{saved:{'swing-quality':'low'}}]){
    browser(b)
    assert.equal(graphics(none,null).portions,false,'A desktop: '+JSON.stringify(b))
  }
})

test('where Auto ends: its last level at that level\'s lowest scale, only where Auto moves the level',()=>{
  browser()
  const desk=open()
  // A desktop at 1920 by 1080: bare, at its floor.
  const {lowest}=resolution(desk.quality,1920,1080,1)
  assert.deepEqual(desk.bottom(1920,1080),{level:3,scale:Math.max(lowest*.8,1-(1-lowest)*levels[3].floor)})
  assert.ok(desk.bottom(1920,1080).scale<1)
  // A phone ends at bare too, at its own floor; High and Low are not Auto's.
  browser({coarse:true,memory:4})
  const phone=open(),end=phone.bottom(412,915)
  assert.equal(end.level,3)
  // Whether a page draws as little as it may: both the level and the scale.
  assert.equal(phone.lowest(412,915),false)
  phone.quality.setLevel(end.level)
  assert.equal(phone.lowest(412,915),false)
  phone.quality.scale=end.scale
  assert.equal(phone.lowest(412,915),true)
  browser()
  assert.equal(open('quality=high').bottom(1920,1080),null)
  browser()
  assert.equal(open('quality=low').bottom(1920,1080),null)
})

test('an arm of the comparison starts at the plainest step and its governor keeps still',()=>{
  // Slow frames with nothing arriving: the light tier's governor sheds, a still one does not.
  const play=(g,options)=>{
    let resized=0
    const pace=g.pace(null,()=>{resized++},()=>false,options)
    pace.size(393,852)
    const before=[g.quality.level,g.quality.scale]
    for(let i=0;i<600;i++)pace.frame(.05,5,i*50)
    return {resized,moved:before[0]!==g.quality.level||before[1]!==g.quality.scale}
  }
  browser({coarse:true})
  assert(play(open('climb=off')).resized>0,'the governor of the class\'s own steps')
  browser({coarse:true})
  assert.deepEqual(play(open('climb=off'),{still:true}),{resized:0,moved:false})
  // barest: Auto's last level at that level's lowest scale, whatever was kept.
  const b=browser({coarse:true})
  const g=open()
  const bottom=g.bottom(393,852)
  g.barest(393,852)
  assert.deepEqual([g.quality.level,g.quality.scale],[bottom.level,bottom.scale])
  assert.equal(g.lowest(393,852),true)
  assert.deepEqual(play(g,{still:true}),{resized:0,moved:false})
  // And a still page keeps no step for other visits.
  assert.deepEqual(Object.keys(b.saved()).filter(k=>k!=='swing-quality'),[])
})

test('a bare start keeps still for its first seconds, then climbs as the tier does',()=>{
  // Fast frames, 60 a second, with nothing arriving: stamps are the frames' own.
  const play=(g,pace,from,seconds)=>{
    let resized=0
    for(let i=0;i<seconds*60;i++)pace.frame(1/60,3,(from+i/60)*1000)
    return [g.quality.level,g.quality.scale]
  }
  browser({coarse:true})
  const g=open()
  g.barest(393,852)
  const bottom=[g.quality.level,g.quality.scale]
  let resized=0
  const pace=g.pace(null,()=>{resized++},()=>false,{still:true,frees:60})
  pace.size(393,852)
  assert.deepEqual(play(g,pace,100,59.9),bottom)
  assert.equal(resized,0)
  // Let go at 60 s after its first frame: up a step at a time to the top.
  play(g,pace,160,4)
  assert(resized<=1)
  const top=play(g,pace,164,120)
  assert.deepEqual(top,[g.quality.range[0],1])
  assert(resized>=3)
  // With no such time it stays for the whole visit.
  browser({coarse:true})
  const h=open()
  h.barest(393,852)
  const stay=h.pace(null,()=>{throw new Error('resized')},()=>false,{still:true})
  stay.size(393,852)
  assert.deepEqual(play(h,stay,100,240),bottom)
})
