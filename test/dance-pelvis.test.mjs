// The dance rides the pack's own standing pelvis: the moves' hip height was
// the default rig's .923 while the gait already reads the measured
// table.pelvisY (spider/index.js) — the last hardcoded pelvis constant, and
// the imported casts danced 7-8% low (§12's dance row). Contract: movement()
// carries the measure on the rig, the whole choreography rides that base
// exactly (the same-clock hip delta between a measured and a default table
// is the full base difference at every tick — the moves' own dips stay
// absolute), and a table without a measure keeps the field unset, so the
// default rig dances where it always stood.
import test from 'node:test'
import assert from 'node:assert/strict'
import {Bone, Group, Matrix4, Quaternion, Vector2, Vector3, Vector4} from 'three'
import {tree, names} from '../src/crowd/rig-layout.js'
import {movement} from '../src/player/movement.js'
import {director} from '../src/player/phases.js'
import {dance} from '../src/player/dance.js'
import {air} from './real-rig.js'

// The layout rig with identity turns — the same stand-in the retarget
// harness falls back to. Bind quats stay identity so the dance's aims read
// straight off the tree.
function layoutTable(pelvisY) {
  const root=new Group()
  const bones=names.map(name=>{const b=new Bone();b.name=name;return b})
  const world={}
  bones.forEach((b,i)=>{
    const [parent,x,y,z]=tree[b.name]
    if(parent)bones[names.indexOf(parent)].add(b)
    else root.add(b)
    world[names[i]]=parent
      ? world[parent].clone().add(new Vector3(x,y,z))
      : new Vector3(x,y,z)
    b.position.set(x,y,z)
  })
  const bind=bones.map((b,i)=>new Matrix4().compose(
    world[names[i]].clone(),new Quaternion(),new Vector3(1,1,1)))
  const table={bones,bind}
  if(pelvisY!==undefined)table.pelvisY=pelvisY
  return {table,root,bones}
}

const u=v=>({value:v})
function dressUp({table,root,bones}) {
  root.updateMatrixWorld(true)
  const uniforms={time:u(0),look:u(new Vector4()),motion:u(new Vector4()),
    recognition:u(new Vector3()),curlLag:u(new Vector3()),damp:u(new Vector2(-1e4,0))}
  const feet=[new Vector3(),new Vector3()],eyes=new Vector3()
  const animate=movement({table,root,uniforms,feet,eyes})
  const direct=director()
  const dt=1/60
  const step=i=>{
    const one=air({mode:'ground',velocity:new Vector3(0,0,0),clearance:0,age:i*dt})
    animate(i*dt,dt,0,i===0,direct(one,dt,i===0))
    root.updateMatrixWorld(true)
  }
  return {table,root,bones,step,dt}
}

// The hip's height across a whole run of the bow, tick by tick.
function bowHeights(pelvisY) {
  const m=dressUp(layoutTable(pelvisY))
  for(let i=0;i<30;i++)m.step(i)
  const groove=dance(m.table.rig)
  groove.play('bow')
  const ys=[]
  for(let k=0;k<240;k++){          // the bow's full ~4 s
    groove(m.dt,true,0,false)
    m.root.updateMatrixWorld(true)
    ys.push(m.bones.find(b=>b.name==='hip').position.y)
  }
  return ys
}

test('movement() carries the pack measure on the rig, and only that',()=>{
  const measured=layoutTable(.995), plain=layoutTable(undefined)
  const mk=({table,root})=>{
    root.updateMatrixWorld(true)
    const uniforms={time:u(0),look:u(new Vector4()),motion:u(new Vector4()),
      recognition:u(new Vector3()),curlLag:u(new Vector3()),damp:u(new Vector2(-1e4,0))}
    movement({table,root,uniforms,feet:[new Vector3(),new Vector3()],eyes:new Vector3()})
    return table.rig
  }
  assert.equal(mk(measured).pelvis,.995,'a measured table rides its pelvis')
  assert.equal(mk(plain).pelvis,undefined,'a table without a measure keeps no field')
})

test('the whole bow rides the measured base exactly: base delta at every tick',()=>{
  const low=bowHeights(.995), def=bowHeights(undefined)
  assert.equal(low.length,def.length)
  // The dance fades in from the gait's own hip over ~0.35 s (its weight
  // ramp, ~21 ticks) — the gait's settle terms move on this synthetic rig,
  // so the exact contract holds once the fade has fully landed.
  let checked=0
  for(let i=25;i<low.length;i++){
    const d=low[i]-def[i]
    assert.ok(Math.abs(d-(.995-.923))<1e-6,
      'tick '+i+': hip delta '+d.toFixed(5)+' is not the full base difference')
    checked++
  }
  assert.ok(checked>200,'the dance actually ran')
  assert.ok(Math.abs(low[low.length-1]-def[def.length-1]-(.995-.923))<1e-6,
    'the base rides to the last tick')
})
