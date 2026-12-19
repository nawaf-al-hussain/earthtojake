// The names over other players' heads: a cell of one canvas for each name
// in the room, painted when the name arrives, and a row of one buffer for
// each label on show.
import test from 'node:test'
import assert from 'node:assert/strict'
import {tags,fade,scale,CELL_W,CELL_H,COLS,ROWS,HOLD,FONT,EVERY,OVER} from '../src/crowd/tags.js'

// A canvas that keeps what is written on it, and where.
function sheet(){
  const texts=[],wipes=[]
  const pen={fillRect:(x,y,w,h)=>wipes.push([x,y,w,h]),strokeText(){},fillText:(text,x,y,most)=>texts.push([text,x,y,most])}
  return {canvas:{width:0,height:0,getContext:()=>pen},pen,texts,wipes}
}
const near=(a,b)=>Math.abs(a-b)<1e-6

test('a label fades in as its player grows on screen, and is a little larger close by',()=>{
  assert.equal(fade(0),0)
  assert.equal(fade(7),0)
  assert.equal(fade(14),1)
  assert.equal(fade(400),1)
  assert.ok(fade(10)>0&&fade(10)<1)
  for(let tall=1;tall<60;tall++)assert.ok(fade(tall+1)>=fade(tall))
  // Tiny, and readable: letters of ten pixels far off, a little over twelve near.
  assert.ok(near(scale(14)*FONT,10))
  assert.ok(near(scale(500)*FONT,12.5))
  for(let tall=1;tall<200;tall++)assert.ok(scale(tall+1)>=scale(tall))
})

test('each name is painted once into a cell of its own, and again only when it changes',()=>{
  const {canvas,texts,wipes}=sheet()
  const labels=tags(null,50,canvas,null)
  assert.equal(canvas.width,1024)
  assert.ok(COLS*CELL_W<=canvas.width&&ROWS*CELL_H<=canvas.height)
  wipes.length=0
  const version=()=>labels.mesh.material.uniforms.atlas.value.version
  const start=version()
  assert.equal(labels.name(7,'Rook'),true)
  assert.equal(labels.name(9,'Swift Heron'),true)
  assert.deepEqual(texts.map(t=>t[0]),['Rook','Swift Heron'])
  assert.deepEqual([labels.cell(7),labels.cell(9),labels.cell(8)],[0,1,-1])
  // Centred in its cell, and never wider than it.
  assert.deepEqual(texts[1].slice(1),[CELL_W+CELL_W/2,18,CELL_W-8])
  assert.deepEqual(wipes,[[0,0,CELL_W,CELL_H],[CELL_W,0,CELL_W,CELL_H]])
  // The two go to the GPU together, with the frame.
  assert.equal(version(),start)
  labels.flush(0)
  assert.equal(version(),start+1)
  // Told the same again: nothing painted, nothing sent to the GPU.
  labels.name(7,'Rook')
  labels.flush(5000)
  assert.equal(texts.length,2)
  assert.equal(version(),start+1)
  // A new name for the same player takes the same cell.
  labels.name(7,'Wren')
  assert.deepEqual([texts.length,labels.cell(7)],[3,0])
  // One who leaves gives the cell up, and the one after takes it.
  assert.equal(labels.name(7,null),false)
  assert.equal(labels.cell(7),-1)
  labels.name(11,'Kite')
  assert.equal(labels.cell(11),0)
  // The second row begins after COLS.
  for(let i=0;i<COLS;i++)labels.name(100+i,'N'+i)
  assert.deepEqual(wipes.at(-1),[CELL_W,CELL_H,CELL_W,CELL_H])
})

test('there is a cell for everyone a page holds, and past that a name has no label',()=>{
  const {canvas}=sheet()
  const labels=tags(null,50,canvas,null)
  for(let i=1;i<=HOLD;i++)assert.equal(labels.name(i,'N'+i),true)
  assert.equal(new Set(Array.from({length:HOLD},(_,i)=>labels.cell(i+1))).size,HOLD)
  assert.equal(labels.name(9000,'Late'),false)
  assert.equal(labels.cell(9000),-1)
  // Until someone leaves.
  labels.name(5,null)
  assert.equal(labels.name(9000,'Late'),true)
})

test('a frame\'s labels are rows in one buffer: where, which cell, how strong, how large',()=>{
  const {canvas}=sheet()
  const labels=tags(null,3,canvas,null)
  const {mesh,data,stride}=labels
  assert.equal(mesh.visible,false)
  assert.equal(mesh.material.depthWrite,false)
  assert.equal(mesh.material.depthTest,true)
  assert.equal(mesh.material.transparent,true)
  // A row for each name, and one for each pause mark.
  assert.equal(data.length,2*3*stride)
  for(let i=0;i<COLS+2;i++)labels.name(i+1,'N'+i)
  labels.flush(0)
  labels.begin()
  // Someone with no name, and someone too small to read, have no label.
  assert.equal(labels.put(999,0,0,0,100),false)
  assert.equal(labels.put(1,0,0,0,6),false)
  assert.equal(labels.put(2,10,20,30,100),true)
  assert.equal(labels.put(COLS+2,-5,2,7,10),true)
  assert.equal(labels.count,2)
  const row=i=>Array.from(data.subarray(i*stride,i*stride+stride))
  // The second cell of the top row of the canvas: the picture's top is v 1.
  const [x,y,z,u,v,shown,size]=row(0)
  assert.deepEqual([x,y,z],[10,20,30])
  assert.ok(near(u,CELL_W/1024)&&near(v,1-CELL_H/1024))
  assert.ok(near(shown,1)&&near(size,scale(100)))
  // The second cell of the second row, fainter and smaller.
  const far=row(1)
  assert.ok(near(far[3],CELL_W/1024)&&near(far[4],1-2*CELL_H/1024))
  assert.ok(near(far[5],fade(10))&&near(far[6],scale(10)))
  // A player still fading in has a label as faint, and none while unseen.
  assert.equal(labels.put(3,0,0,0,100,0),false)
  assert.equal(labels.put(3,1,2,3,100,.25),true)
  assert.ok(near(row(2)[5],.25))
  labels.flush()
  assert.equal(mesh.geometry.instanceCount,3)
  assert.equal(mesh.visible,true)
  // No more than the most at once.
  labels.begin()
  for(let i=1;i<=5;i++)assert.equal(labels.put(i,0,0,0,100),i<=3)
  labels.flush()
  assert.equal(mesh.geometry.instanceCount,3)
  // A frame with none draws nothing.
  labels.begin()
  labels.flush()
  assert.equal(mesh.geometry.instanceCount,0)
  assert.equal(mesh.visible,false)
})

test('showing a label makes nothing new: no paint, no upload, no buffer',()=>{
  const {canvas,texts}=sheet()
  let uploads=0
  const labels=tags({renderer:{initTexture(){uploads++}}},50,canvas,null)
  // The canvas is on the GPU from the start.
  assert.equal(uploads,1)
  for(let i=1;i<=40;i++)labels.name(i,'N'+i)
  // The names go to the GPU as they arrive, before any is drawn.
  labels.flush(0)
  assert.equal(uploads,2)
  const atlas=labels.mesh.material.uniforms.atlas.value
  const version=atlas.version,painted=texts.length,data=labels.data
  const attribute=labels.mesh.geometry.getAttribute('spot')
  for(let frame=0;frame<5;frame++){
    labels.begin()
    for(let i=1;i<=40;i++)assert.equal(labels.put(i,i,2,frame,60),true)
    labels.flush(1000+frame*16)
  }
  assert.equal(atlas.version,version)
  assert.equal(texts.length,painted)
  assert.equal(labels.data,data)
  assert.equal(labels.mesh.geometry.getAttribute('spot'),attribute)
  assert.equal(uploads,2)
})

test('the canvas is sent a few times a second at most, and a name shows only once it is there',()=>{
  const {canvas}=sheet()
  let uploads=0
  const labels=tags({renderer:{initTexture(){uploads++}}},50,canvas,null)
  const shows=id=>{labels.begin();return labels.put(id,0,0,0,100)}
  labels.name(1,'Rook')
  // Painted, not yet sent: no label.
  assert.equal(shows(1),false)
  labels.flush(1000)
  assert.equal(uploads,2)
  assert.equal(shows(1),true)
  // Names that arrive in a rush wait for the one sending, and go together.
  labels.name(2,'Wren')
  labels.flush(1016)
  labels.name(3,'Kite')
  labels.flush(1032)
  assert.equal(uploads,2)
  assert.deepEqual([shows(1),shows(2),shows(3)],[true,false,false])
  labels.flush(1000+EVERY)
  assert.equal(uploads,3)
  assert.deepEqual([shows(2),shows(3)],[true,true])
  // A frame with nothing new sends nothing.
  labels.flush(9000)
  assert.equal(uploads,3)
  // The cell of someone who left never shows their name over the one who
  // takes it: no label until the new name is there.
  labels.name(1,null)
  labels.name(4,'Finch')
  assert.equal(labels.cell(4),0)
  assert.equal(shows(4),false)
  labels.flush(9016)
  assert.equal(shows(4),true)
})

test('names painted before the page\'s face had loaded are painted again, once',async()=>{
  const {canvas,texts}=sheet()
  let loaded,asked
  const fonts={load(face){asked=face;return new Promise(resolve=>{loaded=resolve})}}
  const labels=tags(null,50,canvas,fonts)
  assert.match(asked,/Barlow/)
  labels.name(1,'Rook')
  labels.name(2,'Wren')
  assert.equal(texts.length,2)
  labels.flush(0)
  loaded()
  await null
  await null
  assert.deepEqual(texts.map(t=>t[0]),['Rook','Wren','Rook','Wren'])
  // Shown as they were meanwhile, and sent with the frame.
  labels.begin()
  assert.equal(labels.put(1,0,0,0,100),true)
  const before=labels.mesh.material.uniforms.atlas.value.version
  labels.flush(5000)
  assert.equal(labels.mesh.material.uniforms.atlas.value.version,before+1)
  // A face that cannot be had leaves them as they are.
  const plain=sheet()
  const other=tags(null,50,plain.canvas,{load:()=>Promise.reject(new Error('no face'))})
  other.name(1,'Rook')
  await null
  await null
  assert.equal(plain.texts.length,1)
})

test('someone paused has the pause mark over their name, or where it would be', () => {
  const {canvas}=sheet()
  const labels=tags(null,3,canvas,null)
  const {data,stride}=labels
  labels.name(1,'Rook')
  labels.flush(0)
  labels.begin()
  const row=i=>Array.from(data.subarray(i*stride,i*stride+stride))
  // Named: the name, then the mark lifted over it, as strong and as large.
  assert.equal(labels.put(1,10,20,30,100,.5,true),true)
  assert.equal(labels.count,2)
  const name=row(0),mark=row(1)
  assert.ok(name[3]>=0)
  assert.deepEqual(mark.slice(0,3),[10,20,30])
  assert.equal(mark[3],-1);assert.equal(mark[4],OVER)
  assert.ok(near(mark[5],name[5])&&near(mark[6],name[6]))
  // No name: the mark alone, where the name would be.
  assert.equal(labels.put(999,1,2,3,100,1,true),true)
  assert.equal(labels.count,3)
  assert.equal(row(2)[3],-1);assert.equal(row(2)[4],0)
  // Too small to read, or not showing: neither.
  assert.equal(labels.put(999,1,2,3,6,1,true),false)
  assert.equal(labels.put(1,1,2,3,100,0,true),false)
  assert.equal(labels.count,3)
  // Not paused, no mark.
  assert.equal(labels.put(1,0,0,0,100),true)
  assert.equal(labels.count,4)
  labels.flush()
  assert.equal(labels.mesh.geometry.instanceCount,4)
  // The most at once holds a mark for every one of them.
  labels.begin()
  for(let i=0;i<3;i++)assert.equal(labels.put(i?999:1,0,0,0,100,1,true),true)
  assert.equal(labels.count,4)
  assert.equal(labels.put(1,0,0,0,100,1,true),true)
  assert.equal(labels.count,6)
})
