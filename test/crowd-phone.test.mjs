// What a phone or a low-memory device gets of the crowd: when it begins,
// how much it draws, and how little it makes.
import test from 'node:test'
import assert from 'node:assert/strict'
import {Float32BufferAttribute,Scene} from 'three'
import {calm,settled} from '../src/crowd/calm.js'
import {sighted} from '../src/crowd/sight.js'
import {tags,sized,CELL_W,CELL_H,COLS,ROWS} from '../src/crowd/tags.js'
import {figures,lightest,worn} from '../src/crowd/figure.js'
import {actors,details} from '../src/crowd/actors.js'
import {decode,tiers,SHOWN,LOW_STEP,FULL_LOW,LOW_NAMES} from '../src/crowd/index.js'
import {layers} from '../src/player/layers.js'
import {looks} from '../src/game/look.js'
import {outfits as wardrobe} from '../src/player/wardrobe.js'
import {pattern} from './crowd-pattern.mjs'

// Frames `gap` ms apart for `span` ms, from `now`: the time after them.
function play(gate,now,span,{gap=16,arriving=false}={}){
  for(let t=0;t<span;t+=gap)gate.frame(now+=gap,arriving)
  return now
}

test('the others wait for a stretch of play, then for a quiet one', () => {
  const gate=settled()
  let now=play(gate,1000,calm.least-1000)
  assert.equal(gate.ready,false)
  now=play(gate,now,1500)
  assert.equal(gate.ready,true)
  assert.ok(gate.played>=calm.least&&gate.played<calm.least+1000)
})

test('nothing begins while the city is still arriving, nor straight after', () => {
  const gate=settled()
  let now=play(gate,0,calm.least+5000,{arriving:true})
  assert.equal(gate.ready,false)
  now=play(gate,now,calm.quiet-200)
  assert.equal(gate.ready,false)
  // One more tile: the quiet stretch begins again.
  gate.frame(now+=16,true)
  now=play(gate,now,calm.quiet-200)
  assert.equal(gate.ready,false)
  play(gate,now,400)
  assert.equal(gate.ready,true)
})

test('a late frame begins the quiet stretch again', () => {
  const gate=settled()
  // With every frame on time since the first, as soon as enough is played.
  play(gate,0,calm.least+100)
  assert.equal(gate.ready,true)
  const slow=settled()
  let now=play(slow,0,calm.least-1000)
  slow.frame(now+=calm.slow+20)
  now=play(slow,now,calm.quiet-200)
  assert.equal(slow.ready,false)
  play(slow,now,400)
  assert.equal(slow.ready,true)
})

test('frames too slow to play by never let the others in', () => {
  const gate=settled()
  play(gate,0,calm.late*3,{gap:calm.slow+10})
  assert.equal(gate.ready,false)
})

test('a pause is not play', () => {
  const gate=settled()
  let now=play(gate,0,calm.least/2)
  const played=gate.played
  // Out of sight for a minute.
  gate.frame(now+=60000)
  assert.equal(gate.played,played)
  now=play(gate,now,calm.least/2-1000)
  assert.equal(gate.ready,false)
  play(gate,now,calm.quiet+1000)
  assert.equal(gate.ready,true)
})

test('someone who never stops crossing the city has the others after long enough', () => {
  const gate=settled()
  let now=play(gate,0,calm.late-1000,{arriving:true})
  assert.equal(gate.ready,false)
  play(gate,now,calm.quiet+1500,{arriving:true})
  assert.equal(gate.ready,true)
  // And stays so.
  assert.equal(gate.frame(now+1e6,true),true)
})

test('a phone draws no full characters, as many figures, fewer lines, and holds the names of those in sight', () => {
  assert.equal(FULL_LOW,0)
  const top=tiers[LOW_STEP]
  // A light figure costs a frame next to nothing: as many as anywhere.
  assert.equal(top.figures,SHOWN)
  assert.ok(top.lines>0&&top.lines<tiers[0].lines)
  // A cell for each one drawn, and more for those lately drawn: only
  // those near enough to read have one (sight.js).
  assert.ok(LOW_NAMES.cols*LOW_NAMES.rows>top.figures)
  const [wide,high]=sized(LOW_NAMES.cols,LOW_NAMES.rows),[most,tall]=sized()
  assert.deepEqual([most,tall],[1024,1024])
  assert.ok(wide*high<=most*tall/4)
})

// A canvas that keeps what is written on it, and where.
function sheet(){
  const texts=[]
  const pen={fillRect(){},strokeText(){},fillText:(text,x,y)=>texts.push([text,x,y])}
  return {canvas:{width:0,height:0,getContext:()=>pen},texts}
}
const close=(a,b)=>Math.abs(a-b)<1e-6

test('a smaller canvas of names has its own cells', () => {
  const {canvas,texts}=sheet()
  const labels=tags(null,24,canvas,null,{cols:4,rows:20})
  assert.deepEqual([canvas.width,canvas.height],[512,512])
  assert.equal(labels.hold,80)
  for(let i=1;i<=80;i++)assert.equal(labels.name(i,'N'+i),true)
  assert.equal(labels.name(81,'Late'),false)
  // The sixth name is in the second row, second cell.
  assert.equal(labels.cell(6),5)
  const [,x,y]=texts[5]
  assert.ok(x>CELL_W&&x<2*CELL_W&&y>CELL_H&&y<2*CELL_H)
  labels.begin()
  labels.flush(0)
  labels.begin()
  assert.equal(labels.put(6,1,2,3,60),true)
  assert.ok(close(labels.data[3],CELL_W/512)&&close(labels.data[4],1-2*CELL_H/512))
  // The shader reads the same canvas.
  assert.ok(labels.mesh.material.vertexShader.includes(`vec2(${CELL_W/512},${CELL_H/512})`))
  // And the usual canvas is as it was.
  const usual=sheet()
  const all=tags(null,50,usual.canvas,null)
  assert.deepEqual([usual.canvas.width,usual.canvas.height,all.hold],[1024,1024,COLS*ROWS])
  assert.ok(all.mesh.material.vertexShader.includes(`vec2(${CELL_W/1024},${CELL_H/1024})`))
})

// Cells as tags.js keeps them, with what was asked of them.
function cells(hold){
  const held=new Map(),asked=[]
  return {held,asked,name(id,text){
    asked.push([id,text])
    if(!text){held.delete(id);return false}
    if(!held.has(id)&&held.size>=hold)return false
    held.set(id,text)
    return true
  }}
}

test('a name takes a cell when its player is first drawn, and gives it up a while after', () => {
  const labels=cells(2),names=new Map([[1,'Ada'],[2,'Bo'],[3,'Cy']])
  const sight=sighted(labels,names,4000)
  // Heard, never drawn: no cell.
  sight.named(1,'Ada')
  assert.equal(labels.held.size,0)
  sight.shown(1,0);sight.shown(2,0)
  assert.deepEqual([...labels.held],[[1,'Ada'],[2,'Bo']])
  // Drawn again: nothing asked of the canvas.
  const before=labels.asked.length
  sight.shown(1,16);sight.shown(2,16);sight.sweep(16)
  assert.equal(labels.asked.length,before)
  // Every cell taken: a third waits, and is asked again each frame it is drawn.
  sight.shown(3,32)
  assert.equal(labels.held.has(3),false)
  // The second goes out of sight; a while later its cell is the third's.
  for(let t=48;t<=4100;t+=16){sight.shown(1,t);sight.shown(3,t);sight.sweep(t)}
  assert.deepEqual([...labels.held.keys()].sort(),[1,3])
  assert.equal(sight.count,2)
  // Behind a tower for less than that keeps the cell.
  for(let t=4100;t<7000;t+=16)sight.sweep(t)
  assert.equal(labels.held.has(1),true)
  sight.shown(1,7000);sight.sweep(7016)
  assert.equal(labels.held.has(1),true)
})

test('a new name, no name and leaving reach only those with a cell', () => {
  const labels=cells(8),names=new Map([[1,'Ada'],[2,'Bo']])
  const sight=sighted(labels,names,4000)
  sight.shown(1,0)
  names.set(1,'Ada L');sight.named(1,'Ada L')
  assert.equal(labels.held.get(1),'Ada L')
  // Someone with no name has no cell, however often they are drawn.
  sight.shown(7,0);sight.shown(7,16)
  assert.equal(labels.held.has(7),false)
  // The room takes the name away.
  names.delete(1);sight.named(1,null)
  assert.equal(labels.held.has(1),false)
  sight.shown(1,32)
  assert.equal(labels.held.has(1),false)
  // Leaving gives the cell up at once.
  sight.shown(2,48)
  sight.gone(2)
  assert.equal(labels.held.size,0)
  assert.equal(sight.count,0)
  const asked=labels.asked.length
  sight.gone(2);sight.named(2,'Bo')
  assert.equal(labels.asked.length,asked)
})

const settle=()=>new Promise(go=>setTimeout(go,0))
const person=()=>{const p=pattern();p.mesh.material=layers({});return p}

test('with no characters a person is their lightest figure and nothing more', async () => {
  const scene=new Scene()
  const thinned=[],dyed=[]
  const thin=async(index,position,options)=>{thinned.push(options);return index.slice(0,Math.floor(index.length*.25/3)*3)}
  const c=actors({scene,size:0,cast:async()=>person(),wait:settle,dye:set=>{dyed.push(set);return {}},thin,
    stances:decode(),light:{most:tiers[LOW_STEP].figures}})
  c.want(2)
  for(let i=0;i<400&&!c.ready(2);i++)await settle()
  assert.ok(c.ready(2))
  // One thinning, the lightest; no cloth; no character.
  assert.deepEqual(thinned,[details.at(-1)])
  assert.equal(dyed.length,0)
  assert.equal(c.stats.built,0)
  assert.equal(c.stats.people,1)
  const f=c.figure(2)
  assert.ok(f)
  assert.equal(f.limit,tiers[LOW_STEP].figures)
  assert.deepEqual(c.stats.triangles,[[pattern().mesh.geometry.index.count/3,f.triangles]])
  // No one is placed as a character, and none is made for asking.
  assert.equal(c.place({id:1,person:2,outfit:0,x:0,y:0,z:0,yaw:0,pace:0,action:null,actor:null},0,1/60),null)
  assert.equal(c.stats.late,0)
  assert.equal(dyed.length,0)
  assert.equal(scene.children.filter(o=>o!==f.mesh).length,0)
  // Each outfit's trousers are its own colour, both sides.
  const d=f.uniforms.denim.value
  looks.outfit.forEach((name,o)=>{
    const hex=wardrobe[name]?.trousers
    if(hex===undefined)return
    for(let side=0;side<2;side++){
      assert.ok(close(d[o*6+side*3],(hex>>16&255)/255))
      assert.ok(close(d[o*6+side*3+1],(hex>>8&255)/255))
      assert.ok(close(d[o*6+side*3+2],(hex&255)/255))
    }
  })
})

test('with characters, every level is thinned and the cloth is made as before', async () => {
  const scene=new Scene()
  const thinned=[],dyed=[]
  const thin=async(index,position,options)=>{thinned.push(options);return index.slice(0,Math.floor(index.length*.25/3)*3)}
  const c=actors({scene,size:1,cast:async()=>person(),wait:settle,dye:set=>{dyed.push(set);return {}},thin,
    stances:decode(),light:{most:SHOWN}})
  c.want(2)
  for(let i=0;i<400&&!c.ready(2);i++)await settle()
  assert.deepEqual(thinned,details.slice(1))
  assert.ok(dyed.length>0)
  assert.equal(c.stats.built,1)
})

test('a figure made from its own vertices\' colours is the figure made from the whole mesh\'s', () => {
  const make=()=>{
    const p=pattern(64)
    p.mesh.material=layers({})
    const index=p.mesh.geometry.index
    return {...p,parents:p.bones.map(b=>p.bones.indexOf(b.parent)),seat:p.hang,
      levels:{index,ranges:[{start:0,count:index.count},{start:index.count-30,count:30}]}}
  }
  const stances=decode(),count=looks.outfit.length
  const whole=looks.outfit.map((_,o)=>Float32Array.from({length:64*4},(_,i)=>(i*7+o*13)%101/100))
  const A=make(),B=make()
  const usual=figures({},A,{pigments:whole.map(w=>new Float32BufferAttribute(w,4)),denim:new Float32Array(count*6),stances,limit:SHOWN})
  const cut=lightest(B.mesh.geometry,B.levels.index.array,B.levels.ranges.at(-1))
  const lean=whole.map(w=>worn(cut.kept,w))
  for(const l of lean)assert.equal(l.length,cut.kept.length*4)
  assert.ok(cut.kept.length<64)
  const made=figures({},B,{pigments:lean,denim:new Float32Array(count*6),stances,limit:SHOWN,cut})
  const a=usual.mesh.material.uniforms.tones.value.image,b=made.mesh.material.uniforms.tones.value.image
  assert.deepEqual([b.width,b.height],[a.width,a.height])
  assert.deepEqual(Array.from(b.data),Array.from(a.data))
  assert.equal(made.mesh.geometry.index.count,usual.mesh.geometry.index.count)
  assert.equal(made.triangles,usual.triangles)
})

test('on a phone nothing of the others is made while the city loads, nor before it settles', async () => {
  const asked=[],fetched=globalThis.fetch,placed='location' in globalThis,kept='sessionStorage' in globalThis
  globalThis.fetch=async url=>{asked.push(url);return new Response('on')}
  if(!placed)globalThis.location={search:''}
  const marks=new Map()
  globalThis.sessionStorage={getItem:k=>marks.get(k)??null,setItem:(k,v)=>marks.set(k,v),removeItem:k=>marks.delete(k)}
  const ticks=new Set(),phone={low:true,scene:new Scene(),camera:null,renderer:null,tick:f=>ticks.add(f),untick:f=>ticks.delete(f)}
  let cast=0,on=true
  try{
    const {crowd}=await import('../src/crowd/index.js?calm')
    const joined=crowd({ctx:phone,game:null,city:'manhattan',cast:async()=>{cast++;return person()},
      look:()=>({person:looks.person[2]}),wanted:()=>on})
    for(let i=0;i<20&&!ticks.size;i++)await new Promise(go=>setTimeout(go,0))
    // Asked whether the site has a crowd, then waiting on the frames.
    assert.deepEqual(asked,['/crowd'])
    assert.equal(ticks.size,1)
    const [wait]=ticks
    for(let i=0;i<30;i++)wait()
    assert.equal(ticks.size,1)
    assert.equal(phone.scene.children.length,0)
    assert.equal(cast,0)
    assert.equal(marks.size,0)
    // Turned off on the way: nothing is made, and the tab is not marked in.
    on=false
    wait()
    assert.equal(await joined,null)
    assert.equal(ticks.size,0)
    assert.equal(phone.scene.children.length,0)
    assert.equal(cast,0)
    assert.equal(marks.size,0)
  }finally{
    globalThis.fetch=fetched
    if(!placed)delete globalThis.location
    if(!kept)delete globalThis.sessionStorage
  }
})
