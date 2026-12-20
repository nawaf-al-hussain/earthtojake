import test from 'node:test'
import assert from 'node:assert/strict'
import {BufferGeometry,BufferAttribute,Mesh,MeshBasicMaterial,PerspectiveCamera} from 'three'
import {runner,splitMode,wideMode} from '../src/island/perf/runs.js'
import {SQUARE,FAR,cells} from '../src/island/perf/chunks.js'

// Five squares along x, 64 m apart, each a run of 30 corners.
function squares(){
  const c=new Float32Array(5*SQUARE)
  for(let k=0;k<5;k++)c.set([30*k,30,64*k+32,5,32,46,64*k,0,64*k+64,64],k*SQUARE)
  return c
}
function context(multi,refuses=false){
  const calls=[]
  let error=0
  const gl={UNSIGNED_SHORT:5123,UNSIGNED_INT:5125,
    getExtension:name=>multi&&name==='WEBGL_multi_draw'?{multiDrawElementsWEBGL:(mode,counts,co,type,offsets,oo,n)=>{
      if(refuses){error=1281;return}
      calls.push(['multi',Array.from(counts.slice(0,n)),Array.from(offsets.slice(0,n)),type])}}:null,
    getError(){const e=error;error=0;return e},
    drawElements(mode,count,type,offset){calls.push(['one',count,offset])}}
  return {gl,calls}
}
// A camera at x looking down -z over the squares' row from 100 m off.
function camera(x,fov=20){
  const cam=new PerspectiveCamera(fov,1,1,2000)
  cam.position.set(x,20,140)
  cam.lookAt(x,20,0)
  cam.updateMatrixWorld()
  return cam
}
function mesh(){
  const g=new BufferGeometry()
  g.setIndex(new BufferAttribute(new Uint16Array(150),1))
  return new Mesh(g,new MeshBasicMaterial())
}
// What the renderer does round one draw.
function draw(m,cam,gl){
  m.onBeforeRender(null,null,cam,m.geometry)
  const r=m.geometry.drawRange
  gl.drawElements(4,r.count,gl.UNSIGNED_SHORT,2*r.start)
  const range=[r.start,r.count]
  m.onAfterRender(null,null,cam,m.geometry)
  return range
}

test('a squared mesh draws the run of each square in view, all in one draw',()=>{
  const {gl,calls}=context(true),runs=runner(gl),m=mesh(),on=new Uint8Array([1,1,1,1,1])
  runs.attach(m,squares(),on)
  assert.equal(runs.multi,true)
  // A narrow view of the middle square and its neighbours' edges: three
  // runs, each its own, in one draw.
  assert.deepEqual(draw(m,camera(160),gl),[30,90])
  assert.deepEqual(calls.pop(),['multi',[30,30,30],[60,120,180],5123])
  // Square 2 out of reach: the two others.
  on[2]=0
  draw(m,camera(160),gl)
  assert.deepEqual(calls.pop(),['multi',[30,30],[60,180],5123])
  // Put back for any other pass: the whole geometry.
  assert.deepEqual([m.geometry.drawRange.start,m.geometry.drawRange.count],[0,Infinity])
  // One square in view: a plain draw of it.
  on.fill(0);on[1]=1
  assert.deepEqual(draw(m,camera(160),gl),[30,30])
  assert.deepEqual(calls.pop(),['one',30,60])
  // A view of none of them draws nothing.
  on.fill(1)
  const away=camera(160);away.lookAt(160,20,400);away.updateMatrixWorld()
  assert.deepEqual(draw(m,away,gl),[0,0])
  // The next plain draw of another mesh is its own.
  gl.drawElements(4,12,gl.UNSIGNED_SHORT,0)
  assert.deepEqual(calls.at(-1),['one',12,0])
})

test('without the extension a page draws by reach, each run on its own',()=>{
  const {gl,calls}=context(false),runs=runner(gl,'view'),m=mesh(),on=new Uint8Array([1,1,0,1,1])
  runs.attach(m,squares(),on,[0,1,2,3,4].map(k=>({sphere:[64*k+32,5,32,46],members:[k]})))
  assert.deepEqual([runs.multi,runs.mode],[false,'reach'])
  draw(m,camera(160,90),gl)
  assert.deepEqual(calls.splice(0),[['one',60,0],['one',60,180]])
})

test('desktops draw by view; half of phones and tablets by view and half by reach, where the browser can draw several runs at once',()=>{
  assert.deepEqual(splitMode(null,false,.2),{mode:'reach',drawn:false})
  assert.deepEqual(splitMode('view',false,.2),{mode:'reach',drawn:false})
  assert.deepEqual(splitMode(null,true,.2),{mode:'view',drawn:true})
  assert.deepEqual(splitMode(null,true,.7),{mode:'reach',drawn:true})
  assert.deepEqual(splitMode('reach',true,.2),{mode:'reach',drawn:false})
  assert.deepEqual(splitMode('view',true,.7),{mode:'view',drawn:false})
  assert.deepEqual(splitMode('sideways',true,.7),{mode:'reach',drawn:true})
  // A desktop, with no coarse pointer: by view, uncounted, unless it asks.
  assert.deepEqual(splitMode(null,true,.7,false),{mode:'view',drawn:false})
  assert.deepEqual(splitMode('reach',true,.2,false),{mode:'reach',drawn:false})
  assert.deepEqual(splitMode(null,false,.2,false),{mode:'reach',drawn:false})
  assert.deepEqual(splitMode(null,true,.7,true),{mode:'reach',drawn:true})
  assert.equal(runner(context(false).gl,'view').mode,'reach')
})

test('a computer with Apple graphics draws the wide scenery and the far blocks plain; every other page by runs',()=>{
  // wideMode(asked, apple, coarse): a Mac, in Safari or Chrome, has Apple
  // graphics and no coarse pointer.
  assert.equal(wideMode(null,true,false),'plain')
  // An iPhone or iPad keeps the runs, as does every other computer.
  assert.equal(wideMode(null,true,true),'runs')
  assert.equal(wideMode(null,false,false),'runs')
  assert.equal(wideMode(null,false,true),'runs')
  assert.equal(wideMode(undefined),'runs')
  // ?wide= asks for one either way; anything else is not heard.
  assert.equal(wideMode('runs',true,false),'runs')
  assert.equal(wideMode('plain',false,true),'plain')
  assert.equal(wideMode('sideways',true,false),'plain')
  assert.equal(wideMode('sideways',false,false),'runs')
})

test('by reach, a layer draws each larger ground on and in view, neighbours joined; anything else whole',()=>{
  const {gl,calls}=context(true),runs=runner(gl,'reach'),m=mesh(),on=new Uint8Array(5).fill(1)
  // Ground of squares 0 and 1, of 2 and 3, and of 4.
  const groups=[{sphere:[64,5,32,78],members:[0,1]},{sphere:[192,5,32,78],members:[2,3]},{sphere:[288,5,32,46],members:[4]}]
  runs.attach(m,squares(),on,groups)
  assert.equal(runs.mode,'reach')
  assert.deepEqual(draw(m,camera(160),gl),[0,120])
  assert.deepEqual(calls.pop(),['one',120,0])
  // The first ground out of reach: the second alone.
  on[0]=on[1]=0
  assert.deepEqual(draw(m,camera(160),gl),[60,60])
  // The first and the last: two runs, in one draw.
  on.fill(1);on[2]=on[3]=0
  draw(m,camera(160,90),gl)
  assert.deepEqual(calls.pop(),['multi',[60,30],[0,240],5123])
  // A mesh without larger ground draws whole.
  const whole=mesh()
  runs.attach(whole,squares())
  assert.deepEqual(draw(whole,camera(160),gl),[0,Infinity])
})

test('a browser that refuses a draw of several runs draws the page by reach, each run on its own',()=>{
  const {gl,calls}=context(true,true),runs=runner(gl,'view'),m=mesh()
  runs.attach(m,squares(),new Uint8Array(5).fill(1),[{sphere:[160,5,32,200],members:[0,1,2,3,4]}])
  assert.equal(runs.multi,true)
  draw(m,camera(160),gl)
  assert.deepEqual([runs.multi,runs.mode],[false,'reach'])
  assert.deepEqual(draw(m,camera(160),gl),[0,150])
  assert.deepEqual(calls.pop(),['one',150,0])
})

test('the far tier, sorted by its wider squares, draws only the squares in view, and all by reach',()=>{
  // A row of boxes 1 km long: four far squares, one triangle in each 64 m.
  const n=16,position=new Float32Array(9*n),index=new Uint16Array(3*n)
  for(let t=0;t<n;t++){
    const x=1024-64*t-32
    position.set([x-5,0,10,x+5,0,10,x,30,10],9*t)
    index.set([3*t,3*t+1,3*t+2],3*t)
  }
  const g=new BufferGeometry()
  g.setAttribute('position',new BufferAttribute(position,3))
  g.setIndex(new BufferAttribute(index,1))
  const c=cells(g,FAR,1)
  assert.equal(c.length/SQUARE,4)
  assert.deepEqual(Array.from({length:4},(_,k)=>[c[k*SQUARE],c[k*SQUARE+1]]),[[0,12],[12,12],[24,12],[36,12]])
  const m=new Mesh(g,new MeshBasicMaterial())
  const view=context(true),runs=runner(view.gl)
  runs.attach(m,c)
  // A narrow view of the second square: its run alone, no multi-draw needed.
  assert.deepEqual(draw(m,camera(384,10),view.gl),[c[SQUARE],12])
  assert.deepEqual(view.calls.pop(),['one',12,2*c[SQUARE]])
  // Without multi-draw the far tier is drawn whole, as before.
  const reach=context(false),whole=runner(reach.gl)
  whole.attach(m,c)
  assert.deepEqual(draw(m,camera(384,10),reach.gl),[0,Infinity])
  // A page that draws by reach, each square its own ground: the same square.
  const joined=context(true),byReach=runner(joined.gl,'reach')
  byReach.attach(m,c,null,Array.from({length:4},(_,k)=>({sphere:Array.from(c.subarray(k*SQUARE+2,k*SQUARE+6)),members:[k]})))
  assert.deepEqual(draw(m,camera(384,10),joined.gl),[c[SQUARE],12])
})

test('the view is worked out as the renderer does, with a reversed depth buffer too',()=>{
  // Two squares, one 50 m ahead, one 30 km ahead: past the far plane.
  const c=new Float32Array(2*SQUARE)
  c.set([0,30,0,0,-50,5,-5,-55,5,-45,0,0],0)
  c.set([30,30,0,0,-30000,5,-5,-30005,5,-29995,0,1],SQUARE)
  for(const reversed of [false,true]){
    const cam=new PerspectiveCamera(45,1,.1,26000)
    cam._reversedDepth=reversed
    cam.updateProjectionMatrix()
    cam.updateMatrixWorld()
    const {gl,calls}=context(true),runs=runner(gl),m=mesh()
    runs.attach(m,c)
    assert.deepEqual(draw(m,cam,gl),[0,30],'reversed '+reversed)
    assert.deepEqual(calls.pop(),['one',30,0])
  }
})

test('runs go only to the draw they were worked out for, and only for the mesh\'s own index',()=>{
  const {gl,calls}=context(true),runs=runner(gl),m=mesh()
  runs.attach(m,squares())
  assert.equal(m.userData.runs,true)
  // Another draw between the hook and the mesh's own is drawn as asked.
  m.onBeforeRender(null,null,camera(64*2.5,60),m.geometry)
  const r=m.geometry.drawRange
  gl.drawElements(4,12,gl.UNSIGNED_SHORT,0)
  assert.deepEqual(calls.pop(),['one',12,0])
  gl.drawElements(4,r.count,gl.UNSIGNED_SHORT,2*r.start)
  assert.deepEqual(calls.pop()[0],'one','the runs were let go')
  m.onAfterRender(null,null,null,m.geometry)
  // The hook handed another geometry, as a copy of the mesh would, leaves it.
  const other=new BufferGeometry()
  other.setIndex(new BufferAttribute(new Uint16Array(60),1))
  m.onBeforeRender(null,null,camera(64*2.5,60),other)
  assert.deepEqual([other.drawRange.start,other.drawRange.count],[0,Infinity])
  gl.drawElements(4,60,gl.UNSIGNED_SHORT,0)
  assert.deepEqual(calls.pop(),['one',60,0])
})

test('an index written again by tiles: each tile written is a square, in the order written',async()=>{
  const {bounds,written}=await import('../src/island/perf/chunks.js')
  // Three tiles in a row of a four-column grid, a triangle of walls each (the
  // second two), and no roofs; corners at the tile's x, heights 0 to 10.
  const position=new Float32Array([0,0,0, 10,0,0, 0,10,0, 256,0,0, 266,0,0, 256,10,0, 512,0,0, 522,0,0, 512,10,0])
  const index=new Uint16Array([0,1,2, 3,4,5,3,5,4, 6,7,8])
  const spans=[4,0,3,0,0, 5,3,9,0,0, 6,9,12,0,0]
  const boxes=bounds(index,position,spans,1)
  assert.deepEqual(Array.from(boxes.subarray(6,12)),[256,0,0,266,10,0])
  // The middle tile held by a near one: the other two, one after the other.
  const held=new Uint8Array(8);held[5]=1
  const c=written(spans,1,boxes,held,4)
  assert.equal(c.length,2*SQUARE)
  assert.deepEqual(Array.from(c.subarray(0,2)),[0,3])
  assert.deepEqual(Array.from(c.subarray(SQUARE,SQUARE+2)),[3,3])
  assert.deepEqual(Array.from(c.subarray(SQUARE+10,SQUARE+12)),[2,1],'the tile\'s column and row')
  assert.ok(Math.abs(c[SQUARE+2]-517)<1e-6&&Math.abs(c[SQUARE+5]-Math.hypot(10,10)/2)<1e-6)
  // Roofs, where there are none: nothing.
  assert.equal(written(spans,3,bounds(index,position,spans,3),held,4).length,0)
})

test('the runs put back the range they found: the part of an index in use stays so',()=>{
  const {gl}=context(true),runs=runner(gl),m=mesh()
  m.geometry.setDrawRange(0,90)
  runs.attach(m,squares().subarray(0,3*SQUARE))
  m.onBeforeRender(null,null,camera(64*1.5,10),m.geometry)
  assert.deepEqual([m.geometry.drawRange.start,m.geometry.drawRange.count],[30,30])
  m.onAfterRender(null,null,null,m.geometry)
  assert.deepEqual([m.geometry.drawRange.start,m.geometry.drawRange.count],[0,90])
})
