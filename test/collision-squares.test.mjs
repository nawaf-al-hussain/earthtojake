import test from 'node:test'
import assert from 'node:assert/strict'
import {geometry,prepare,spread} from '../src/game/motion/geometry.js'

// A small deterministic random sequence.
function random(seed){
  return ()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296}
}
// Long rotated walls, piers and spans whose boxes are hundreds of metres
// wide, as a waterfront's are, among ordinary solids.
function solids(n,rand){
  const list=[]
  for(let i=0;i<n;i++){
    const long=rand()<.6
    list.push({x:(rand()-.5)*6000,y:rand()*40,z:(rand()-.5)*3000,w:long?120+rand()*900:2+rand()*30,
      h:1+rand()*60,d:long?2+rand()*12:2+rand()*30,yaw:rand()*Math.PI*2,r:0,tag:rand()<.5?'building':'prop',
      grip:rand()<.5,roof:true,camera:rand()<.8,player:rand()<.9,slope:0})
  }
  return list
}

test('a query of the large solids keeps the same solids in the same order as a walk of the whole list',()=>{
  const rand=random(7)
  const list=solids(900,rand).map((s,i)=>prepare({},s,i,false))
  list.push(prepare({},{x:0,y:0,z:0,w:Infinity,h:1,d:4},900,false))
  const wide=spread(list)
  let kept=0
  for(let q=0;q<4000;q++){
    const size=q%10===0?400+rand()*2000:rand()*120
    const x0=(rand()-.5)*7000,z0=(rand()-.5)*3500,x1=x0+size*rand(),z1=z0+size*rand(),y0=rand()*50,y1=y0+rand()*60
    const inside=s=>s.minX<=x1&&s.maxX>=x0&&s.minZ<=z1&&s.maxZ>=z0&&s.minY<=y1&&s.maxY>=y0
    const got=[]
    wide.collect(x0,z0,x1,z1,bucket=>{for(const s of bucket)if(inside(s))got.push(s.id)})
    const want=list.filter(inside).map(s=>s.id)
    assert.deepEqual(got,want)
    kept+=want.length
  }
  assert(kept>1000,'The queries meet many solids')
  // Boxes that are not finite walk the whole list, as before.
  for(const box of [[-Infinity,0,Infinity,10],[NaN,0,10,10],[0,-1e9,10,1e9]]){
    let seen=0
    wide.collect(...box,bucket=>{seen+=bucket.length})
    assert.equal(seen,list.length)
  }
})

test('the collision answers are those of a walk of every large solid',()=>{
  const rand=random(11)
  const shapes=solids(700,rand)
  const ctx={shapes}
  const geo=geometry(ctx,{x:0,y:0,z:0})
  const fixed=shapes.map((s,i)=>prepare({},s,i,false))
  for(let q=0;q<3000;q++){
    const x=(rand()-.5)*6000,z=(rand()-.5)*3000,y=rand()*60,r=rand()*40
    const a={x,y,z},b={x:x+(rand()-.5)*2*r,y:y+(rand()-.5)*r,z:z+(rand()-.5)*2*r}
    const x0=Math.min(a.x,b.x)-1,x1=Math.max(a.x,b.x)+1,z0=Math.min(a.z,b.z)-1,z1=Math.max(a.z,b.z)+1
    const got=geo.query(x0,z0,x1,z1,[],y-30,y+30).map(s=>s.id).sort((m,n)=>m-n)
    const want=fixed.filter(s=>s.minX<=x1&&s.maxX>=x0&&s.minZ<=z1&&s.maxZ>=z0&&s.minY<=y+30&&s.maxY>=y-30).map(s=>s.id)
    assert.deepEqual(got,want)
  }
})
