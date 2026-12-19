import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {firstView,atBottom,probe,picked} from '../src/probe.js'

// A page whose frame costs cpu ms in the render call, then fixed ms plus
// perPixel ms a pixel of its buffer on the card, on a clock that only moves
// as it draws.
function page(fixed,perPixel,w=1000,h=500,cpu=0){
  let t=0,size=[w,h]
  const sizes=[],frames=[]
  const now=()=>t
  let owed=0
  const gl={RGBA:0,UNSIGNED_BYTE:0,readPixels:()=>{t+=owed;owed=0}}
  const render=()=>{t+=cpu;owed=fixed+perPixel*size[0]*size[1];frames.push(size.join('x'))}
  const resize=(a,b)=>{size=[Math.round(a),Math.round(b)];sizes.push(size.join('x'))}
  return {now,gl,render,resize,sizes,frames,elapsed:()=>t}
}

test('the first view splits into a part of fixed size and a part that goes with pixels',()=>{
  const p=page(6,18/5e5)
  const r=firstView(p.render,p.gl,p.resize,1000,500,{now:p.now})
  assert.ok(Math.abs(r.ms-24)<1e-9)
  assert.ok(Math.abs(r.fixed-.25)<1e-9,String(r.fixed))
  // Three frames at the page's size, four at a sixteenth of the pixels, and back.
  assert.deepEqual(p.sizes,['250x125','1000x500'])
  assert.equal(p.frames.length,2*probe.frames+1)
  assert.equal(r.cpu,0)
  // The render call's own part counts as fixed, and is kept apart.
  const q=firstView(...args(page(2,18/5e5,1000,500,4)))
  assert.ok(Math.abs(q.ms-24)<1e-9&&Math.abs(q.fixed-.25)<1e-9&&Math.abs(q.cpu-4/24)<1e-9,JSON.stringify(q))
  // All in pixels, or none.
  assert.equal(firstView(...args(page(0,1e-5))).fixed,0)
  assert.equal(firstView(...args(page(10,0))).fixed,1)
})
const args=p=>[p.render,p.gl,p.resize,1000,500,{now:p.now}]

test('the measure stays within its time, and leaves out what would not fit',()=>{
  // 400 ms a frame: three at full fit, the small ones would not.
  let p=page(400,0)
  let r=firstView(...args(p))
  assert.deepEqual(r,{ms:400,fixed:null,cpu:0})
  assert.ok(p.elapsed()<=probe.most)
  assert.deepEqual(p.sizes,[],'never resized')
  // 900 ms: one frame, then nothing more.
  p=page(900,0)
  r=firstView(...args(p))
  assert.deepEqual([r.ms,r.fixed,p.frames.length],[900,null,1])
  // 250 ms at full, mostly pixels: the small frames fit and are measured.
  p=page(10,240/5e5)
  r=firstView(...args(p))
  assert.ok(r.fixed!==null&&p.elapsed()<=probe.most,JSON.stringify(r)+' '+p.elapsed())
  // The buffer is put back even when a frame throws.
  p=page(5,1e-5)
  let n=0
  const render=()=>{if(++n===5)throw new Error('lost');p.render()}
  assert.throws(()=>firstView(render,p.gl,p.resize,1000,500,{now:p.now}))
  assert.equal(p.sizes.at(-1),'1000x500')
})

test('a third of phones and desktops take the measure, never a tablet or a page back from a loss',()=>{
  assert.equal(picked({coarse:false,side:800,lost:false},.3),true)
  assert.equal(picked({coarse:false,side:800,lost:false},.34),false)
  assert.equal(picked({coarse:true,side:390,lost:false},.1),true)
  assert.equal(picked({coarse:true,side:820,lost:false},.1),false)
  // A touch screen of unknown size counts as a tablet.
  assert.equal(picked({coarse:true,side:NaN,lost:false},.1),false)
  assert.equal(picked({coarse:false,side:800,lost:true},.1),false)
})

test("the page asks the device's screen for its size, not the loading screen",()=>{
  const main=readFileSync(new URL('../src/main.js',import.meta.url),'utf8')
  assert.match(main,/const screen=document/)
  assert.doesNotMatch(main,/(?<!window\.)\bscreen\.(width|height)/)
})

test('half of the measured pages take it where Auto ends, and go back to their own level and buffer',()=>{
  assert.equal(probe.bottom,1/2)
  const p=page(6,18/5e5),levels=[]
  const level=(l,scale)=>levels.push([l,scale])
  const r=atBottom(p.render,p.gl,p.resize,level,2000,1000,{level:3,scale:.5},{level:0,scale:1},{now:p.now})
  // At half the side: the same 1000 by 500 as above, so the same split.
  assert.ok(Math.abs(r.ms-24)<1e-9&&Math.abs(r.fixed-.25)<1e-9,JSON.stringify(r))
  assert.deepEqual(levels,[[3,.5],[0,1]])
  assert.deepEqual(p.sizes,['1000x500','250x125','1000x500','2000x1000'])
  // One frame at the bottom before the measure, so its new targets are not timed.
  assert.equal(p.frames.length,2*probe.frames+2)
  assert.ok(p.elapsed()<=probe.most)
  // A bottom frame that takes half the time or more: nothing measured, and back.
  const slow=page(800,0),back=[]
  assert.equal(atBottom(slow.render,slow.gl,slow.resize,(l,s)=>back.push([l,s]),2000,1000,{level:3,scale:.5},{level:1,scale:.9},{now:slow.now}),null)
  assert.deepEqual([back,slow.sizes.at(-1)],[[[3,.5],[1,.9]],'2000x1000'])
  // Everything within the one limit, the frame at the bottom included.
  const mid=page(300,0)
  const m=atBottom(mid.render,mid.gl,mid.resize,()=>{},2000,1000,{level:3,scale:.5},{level:0,scale:1},{now:mid.now})
  assert.ok(mid.elapsed()<=probe.most,String(mid.elapsed()))
  assert.equal(m.fixed,null)
  // Back even when a frame throws.
  const lost=page(5,1e-5),again=[]
  let n=0
  const render=()=>{if(++n===3)throw new Error('lost');lost.render()}
  assert.throws(()=>atBottom(render,lost.gl,lost.resize,(l,s)=>again.push([l,s]),2000,1000,{level:3,scale:.5},{level:0,scale:1},{now:lost.now}))
  assert.deepEqual([again.at(-1),lost.sizes.at(-1)],[[0,1],'2000x1000'])
})
