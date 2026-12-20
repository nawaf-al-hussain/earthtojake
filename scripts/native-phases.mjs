// Drive movement() through the motor's full action vocabulary — run, jump,
// swing, dive, wall — and check every bone stays within a sane envelope of
// the hips. Prints the worst bone per phase, so a warp names itself.
import {readFile} from 'node:fs/promises'
import * as T from 'three'
import {movement} from '../src/player/movement.js'
import {tree,names} from '../src/crowd/rig-layout.js'

async function build(kind){
  if(kind==='standin'){
    const bones=names.map(name=>{const b=new T.Bone();b.name=name;return b})
    for(const b of bones){const [parent,x,y,z]=tree[b.name]
      if(parent)bones[names.indexOf(parent)].add(b);b.position.set(x,y,z)}
    const root=new T.Group();root.name='rig'
    for(const b of bones)if(!b.parent||!b.parent.isBone)root.add(b)
    root.updateMatrixWorld(true)
    return {bones,bind:bones.map(b=>b.matrixWorld.clone().invert()),root}
  }
  const id=process.argv[2]??'spider'
  const pack=await readFile('out/people/'+id+'.bin')
  const n=pack.readUInt32LE(0)
  const {descriptor}=JSON.parse(pack.subarray(4,4+n).toString())
  const nodes=descriptor.nodes
  const byName=Object.fromEntries(nodes.map((nd,i)=>[nd.name,i]))
  const bones=names.map(name=>{const b=new T.Bone();b.name=name;return b})
  for(const b of bones){
    const [parent]=tree[b.name]
    const nd=nodes[byName[b.name]]
    if(nd.translation)b.position.fromArray(nd.translation)
    if(parent)bones[byName[parent]].add(b)
  }
  const root=new T.Group();root.name='rig'
  for(const b of bones)if(!b.parent||!b.parent.isBone)root.add(b)
  root.updateMatrixWorld(true)
  return {bones,bind:bones.map(b=>b.matrixWorld.clone().invert()),root}
}

const u=v=>({value:v})
const V=()=>new T.Vector3()
async function rig(kind){
  const {bones,bind,root}=await build(kind)
  const table={bones,bind}
  const uniforms={time:u(0),wind:u(.65),night:u(0),lit:u(1),
    look:u(new T.Vector4()),motion:u(new T.Vector4()),
    recognition:u(new T.Vector3()),flow:u(new T.Vector3()),
    curlLag:u(new T.Vector3()),damp:u(new T.Vector2(-1e4,0))}
  const feet=[V(),V()],eyes=V()
  const animate=movement({table,root,uniforms,feet,eyes})
  return {bones,root,animate,feet,eyes}
}

const act=(mode,extra={})=>({mode,move:mode==='ground'?'run':null,
  velocity:new T.Vector3(0,0,extra.speed??0),
  windup:!!extra.windup,dive:!!extra.dive,impact:extra.impact??0,
  paused:false,...extra})

const PHASES=[
  ['ready','ground',60,{speed:0}],
  ['run8','ground',180,{speed:8}],
  ['jump windup','ground',30,{speed:8,windup:true}],
  ['air','air',90,{speed:8}],
  ['swing','swing',120,{speed:10}],
  ['dive','air',60,{speed:12,dive:true}],
  ['land','ground',30,{speed:6,impact:.5}],
  ['wall','wall',120,{speed:4}],
]

for(const kind of ['standin',process.argv[2]??'spider']){
  console.log('=== '+kind+' ===')
  const r=await rig(kind)
  let bad=0
  for(const [tag,mode,steps,extra] of PHASES){
    let worst=0,worstName='',nan=0
    for(let i=0;i<steps;i++){
      const t=(i+1)/60
      r.animate(t,1/60,extra.speed??4,i===0&&tag==='ready',act(mode,extra))
      r.root.updateMatrixWorld(true)
      const hipW=new T.Vector3()
      r.bones[names.indexOf('hip')].getWorldPosition(hipW)
      for(const b of r.bones){
        const p=new T.Vector3();b.getWorldPosition(p)
        const d=p.distanceTo(hipW)
        if(!Number.isFinite(d)||!Number.isFinite(b.quaternion.x+b.quaternion.y+b.quaternion.z+b.quaternion.w))nan++
        else if(d>worst){worst=d;worstName=b.name}
      }
    }
    const flag=worst>1.35?' <<< OUT OF ENVELOPE':nan?' <<< NaN':''
    console.log(tag.padEnd(12),'max bone dist',worst.toFixed(2),'m ('+worstName+')',
      nan?('nan:'+nan):'',flag)
    if(worst>1.35||nan)bad++
  }
  console.log(kind,bad?bad+' PHASES DEFORMED':'all phases sane')
}
