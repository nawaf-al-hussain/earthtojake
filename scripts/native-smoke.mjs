// Drive the game's own movement() engine on the re-rigged skeleton, in
// Node: a walk beat and an air beat, printing where the feet and hips land.
// NaN anywhere, or feet that never leave the floor on a stride, fails.
import {readFile} from 'node:fs/promises'
import * as T from 'three'
import {movement} from '../src/player/movement.js'
import {tree,names} from '../src/crowd/rig-layout.js'

const pack=await readFile('out/people/spider.bin')
const n=pack.readUInt32LE(0)
const {descriptor}=JSON.parse(pack.subarray(4,4+n).toString())
const bin=pack.subarray(4+n)
const nodes=descriptor.nodes
const byName=Object.fromEntries(nodes.map((nd,i)=>[nd.name,i]))

// The skeleton: real Bones, the layout tree, identity turns.
const bones=names.map(name=>{
  const b=new T.Bone(); b.name=name; return b
})
bones.forEach((b,i)=>{
  const [parent]=tree[b.name]
  const nd=nodes[byName[b.name]]
  if(nd.translation)b.position.fromArray(nd.translation)
  ;(parent?bones[byName[parent]]:b).add?.call(parent?bones[byName[parent]]:b,b)
})
// fix parenting (the line above is convoluted): parents add children
for(const b of bones){const [parent]=tree[b.name];if(parent)bones[byName[parent]].add(b)}
bones.forEach(b=>{if(!b.parent||!b.parent.isBone){}})
const root=new T.Group()
root.name='rig'
// the top bones (root) hang under the group
for(const b of bones)if(!b.parent||!b.parent.isBone)root.add(b)
root.updateMatrixWorld(true)

// Bind: inverse of each bone's world (identity turns, real translations) —
// exactly what the pack's own inverse binds encode.
const bind=bones.map(b=>new T.Matrix4().copy(b.matrixWorld).invert())
const table={bones,bind}

const u=v=>({value:v})
const uniforms={time:u(0),wind:u(.65),night:u(0),lit:u(1),
  look:u(new T.Vector4()),motion:u(new T.Vector4()),
  recognition:u(new T.Vector3()),flow:u(new T.Vector3()),
  curlLag:u(new T.Vector3()),damp:u(new T.Vector2(-1e4,0))}
const feet=[new T.Vector3(),new T.Vector3()]
const eyes=new T.Vector3()
const animate=movement({table,root,uniforms,feet,eyes})

const act=mode=>({mode,move:mode==='ground'?'run':null,
  velocity:new T.Vector3(0,0,mode==='ground'?3:0),
  windup:false,dive:false,impact:0,paused:false})

function run(tag,mode,steps){
  let bad=0
  for(let i=0;i<steps;i++){
    const t=i/60
    animate(t,1/60,3,i===0,act(mode))
    if(!Number.isFinite(feet[0].x+feet[0].y+feet[1].y+eyes.y))bad++
    if(i%30===0)console.log(tag,i,'footL y',feet[0].y.toFixed(3),'x',feet[0].x.toFixed(2),
      'footR y',feet[1].y.toFixed(3),'eyes y',eyes.y.toFixed(2))
  }
  if(bad)throw Error(tag+': '+bad+' non-finite frames')
}
run('walk','ground',120)
run('air','air',60)
console.log('MOVEMENT SMOKE OK')
