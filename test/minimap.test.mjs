import test from 'node:test'
import assert from 'node:assert/strict'
import {band,footprints} from '../src/game/routes/minimap.js'

test('roofs fall in bands of height above the street',()=>{
  assert.deepEqual([0,29.9,30,79,80,149,150,249,250,460].map(band),[0,0,1,1,2,2,3,3,4,4])
})

test('footprints keep standing blocks, lowest first, with their height above the street',()=>{
  const blocks=footprints([
    {x:10,y:180,z:20,w:30,h:400,d:30,tag:'building'},
    {x:10,y:-4.2,z:20,w:60,h:30,d:60,yaw:.5},
    {x:0,y:-19,z:0,w:40,h:.4,d:40,tag:'paving'},
    {x:0,y:0,z:0,w:20,h:20,d:20,tag:'prop'},
    {x:0,y:0,z:0,w:20,h:20,d:20,dynamic:true},
    {x:5,y:0,z:5,r:6,h:30}
  ])
  assert.equal(blocks.length,18)
  const rows=[0,6,12].map(i=>Array.from(blocks.subarray(i,i+6),v=>Math.round(v*100)/100))
  assert.deepEqual(rows,[
    [10,20,30,30,.5,30],
    [5,5,6,6,0,34.2],
    [10,20,15,15,0,399.2]
  ])
})

// A canvas that keeps every colour filled on it, in order.
function page(){
  const fills=[]
  const context=new Proxy({},{
    get:(o,k)=>k in o ? o[k] : ()=>{},
    set:(o,k,v)=>{ o[k]=v; if (k==='fillStyle') fills.push(v); return true }
  })
  globalThis.devicePixelRatio=1
  globalThis.document={createElement:()=>({clientWidth:100,width:0,height:0,setAttribute(){},getContext:()=>context})}
  return fills
}

test('the map in free roam keeps the plan, the player and north, and no checkpoint',async ()=>{
  const {PerspectiveCamera,Vector3}=await import('three')
  const {minimap}=await import('../src/game/routes/minimap.js')
  const camera=new PerspectiveCamera()
  camera.position.set(0,50,0)
  camera.lookAt(0,50,-10)
  camera.updateMatrixWorld()
  const motor={position:new Vector3(0,50,0)}
  // A run on its way, the next checkpoint and the one after both near.
  const run={state:'run',mark:1,motor,course:[{x:0,z:-60,r:8},{x:30,z:-90,r:8},{x:-40,z:-120,r:8}]}
  const fills=page()
  minimap({append(){}},new Float32Array(),null).draw(run,camera,0)
  const cool='#47d8c7'
  assert.equal(fills.filter(c=>c===cool).length,2)
  const bare=page()
  const map=minimap({append(){}},new Float32Array(),null)
  map.draw(run,camera,0,false)
  assert.equal(bare.includes(cool),false)
  // Still the ground, the player's marker and the north letter.
  assert.deepEqual(bare,['#2e2c3a','#ff7a4a','#ffedcf'])
  // Within a twelfth of a second the map waits, unless the marks come or go.
  map.draw(run,camera,.01,false)
  assert.equal(bare.length,3)
  map.draw(run,camera,.02)
  assert.equal(bare.filter(c=>c===cool).length,2)
  delete globalThis.document
  delete globalThis.devicePixelRatio
})

// Where the map puts its N, as a compass angle on the map: 0 straight up,
// a quarter turn on the right.
async function northOn(north,forward){
  const {PerspectiveCamera,Vector3}=await import('three')
  const {minimap}=await import('../src/game/routes/minimap.js')
  const at=[]
  const context=new Proxy({},{get:(o,k)=>k==='fillText' ? (text,x,y)=>{ if (text==='N') at.push([x,y]) } : k in o ? o[k] : ()=>{},
    set:(o,k,v)=>{ o[k]=v; return true }})
  globalThis.devicePixelRatio=1
  globalThis.document={createElement:()=>({clientWidth:100,width:0,height:0,setAttribute(){},getContext:()=>context})}
  const camera=new PerspectiveCamera()
  camera.position.set(300,50,-200)
  camera.lookAt(300+forward[0],50,-200+forward[1])
  camera.updateMatrixWorld()
  const run={state:'idle',mark:0,motor:{position:new Vector3(300,50,-200)},course:[]}
  minimap({append(){}},new Float32Array(),null,north).draw(run,camera,0,false)
  delete globalThis.document
  delete globalThis.devicePixelRatio
  assert.equal(at.length,1)
  const [x,y]=at[0]
  return Math.round(Math.atan2(x-50,50-y)*180/Math.PI)
}

test('on the island the N points up the island, the avenues uptown, and turns with the view',async ()=>{
  const island=await import('../src/game/routes/manhattan.js')
  assert.deepEqual(island.north,[1,0])
  // Facing up an avenue the N is straight ahead; facing down it, behind.
  assert.equal(await northOn(island.north,[1,0]),0)
  assert.equal(Math.abs(await northOn(island.north,[-1,0])),180)
  // Facing the East River (+z) uptown is on the left; facing the Hudson, the right.
  assert.equal(await northOn(island.north,[0,1]),-90)
  assert.equal(await northOn(island.north,[0,-1]),90)
  // Half way between: up the island and toward the East River.
  assert.equal(await northOn(island.north,[1,1]),-45)
})

test('in Sunset City the N stays where it was, along +z',async ()=>{
  const loop=await import('../src/game/routes/course.js')
  assert.deepEqual(loop.north,[0,1])
  assert.equal(await northOn(loop.north,[0,1]),0)
  assert.equal(await northOn(loop.north,[1,0]),90)
  assert.equal(await northOn(loop.north,[-1,0]),-90)
  // The map's own default is the same.
  assert.equal(await northOn(undefined,[1,0]),90)
})

test('the others in the city are small pale dots within the map\'s reach, under the player\'s arrow',async ()=>{
  const {PerspectiveCamera,Vector3}=await import('three')
  const {minimap}=await import('../src/game/routes/minimap.js')
  // A canvas that keeps each circle drawn and each colour filled, in order.
  const done=[]
  const context=new Proxy({},{
    get:(o,k)=>k==='arc' ? (x,y,r)=>done.push(['arc',Math.round(x),Math.round(y),r]) : k in o ? o[k] : ()=>{},
    set:(o,k,v)=>{ o[k]=v; if (k==='fillStyle') done.push(['fill',v]); return true }
  })
  globalThis.devicePixelRatio=1
  globalThis.document={createElement:()=>({clientWidth:100,width:0,height:0,setAttribute(){},getContext:()=>context})}
  const camera=new PerspectiveCamera()
  camera.position.set(0,50,0)
  camera.lookAt(0,50,-10)
  camera.updateMatrixWorld()
  const run={state:'idle',mark:0,motor:{position:new Vector3(0,50,0)},course:[]}
  // Three others: one ahead, one to the right, one far beyond the map.
  const where=[[0,-210],[105,0],[0,-5000]]
  let asked=0,given=null
  const others={spots(into){
    asked++
    given=into
    where.forEach(([x,z],i)=>{ into[i*2]=x; into[i*2+1]=z })
    return where.length
  }}
  const map=minimap({append(){}},new Float32Array(),null)
  map.draw(run,camera,0,false,others)
  // A dot's size goes with the map's: 2 px on one of 124 px or more, less on a smaller one.
  const size=100/62
  const dots=done.filter(d=>d[0]==='arc'&&d[3]===size)
  // Ahead is up and right is right, at the map's scale; the far one is left out.
  assert.deepEqual(dots,[['arc',50,28,size],['arc',61,50,size]])
  // Pale, after the ground and before the player's own orange arrow and north.
  assert.deepEqual(done.filter(d=>d[0]==='fill').map(d=>d[1]),['#2e2c3a','#ffedcf','#ff7a4a','#ffedcf'])
  assert.ok(done.indexOf(dots[1])<done.findIndex(d=>d[1]==='#ff7a4a'))
  // Read once a redraw, into the same array each time, and not between redraws.
  const first=given
  map.draw(run,camera,.01,false,others)
  assert.equal(asked,1)
  map.draw(run,camera,.2,false,others)
  assert.equal(asked,2)
  assert.equal(given,first)
  assert.ok(given instanceof Float32Array)
  // With no one in reach nothing more is filled than without a crowd.
  where.length=0
  where.push([0,-5000])
  done.length=0
  map.draw(run,camera,.4,false,others)
  assert.deepEqual(done.filter(d=>d[0]==='fill').map(d=>d[1]),['#2e2c3a','#ff7a4a','#ffedcf'])
  assert.equal(done.filter(d=>d[0]==='arc'&&d[3]===size).length,0)
  delete globalThis.document
  delete globalThis.devicePixelRatio
})
