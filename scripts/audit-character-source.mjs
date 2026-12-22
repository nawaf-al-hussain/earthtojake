// Audit a character-source .glb BEFORE any binding work: scene graph, skins,
// mesh stats, and skeleton measurements (height, arm span, rest-pose check).
// Written for the Miles-rescue session: never bind a source that fails the
// checklist — measure first.
import {readFile} from 'node:fs/promises'
import {NodeIO} from '@gltf-transform/core'
import {ALL_EXTENSIONS} from '@gltf-transform/extensions'
import * as T from 'three'

const src=process.argv[2]
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS)
const doc=await io.readBinary(new Uint8Array(await readFile(src)))
const root=doc.getRoot()

const world=new Map()
function accum(n,parent){
  const mm=new T.Matrix4().compose(
    new T.Vector3(...n.getTranslation()),
    new T.Quaternion(...n.getRotation()),
    new T.Vector3(...(n.getScale()??[1,1,1])))
  mm.premultiply(parent)
  world.set(n,mm.clone())
  for(const c of n.listChildren())accum(c,mm)
}
for(const scene of root.listScenes())
  for(const n of scene.listChildren())accum(n,new T.Matrix4())

console.log('== nodes with meshes/skins (depth-limited) ==')
function walk(n,d){
  const tags=[]
  if(n.getMesh())tags.push('mesh')
  if(n.getSkin())tags.push('SKIN')
  if(tags.length||d<2)console.log('  '.repeat(d)+n.getName()+' ['+
    tags.join(',')+'] t='+n.getTranslation().map(x=>+x.toFixed(2)).join(','))
  for(const c of n.listChildren())if(d<3)walk(c,d+1)
}
for(const scene of root.listScenes())
  for(const n of scene.listChildren())walk(n,0)

console.log('== meshes ==')
const bbox=a=>{
  let mn=a.getMin([]),mx=a.getMax([])
  if(!mn||!mx){
    const n=a.getCount(),stride=Math.max(1,Math.floor(n/5000))
    mn=[Infinity,Infinity,Infinity];mx=[-Infinity,-Infinity,-Infinity]
    const e=[0,0,0]
    for(let i=0;i<n;i+=stride){a.getElement(i,e)
      for(let k=0;k<3;k++){mn[k]=Math.min(mn[k],e[k]);mx[k]=Math.max(mx[k],e[k])}}
  }
  return [mn,mx]
}
for(const mesh of root.listMeshes())
  for(const prim of mesh.listPrimitives()){
    const pos=prim.getAttribute('POSITION')
    const [mn,mx]=bbox(pos)
    console.log(mesh.getName(),pos.getCount()+' verts',
      prim.getIndices()?.getCount()+' idx',
      'bbox',mn.map(x=>+x.toFixed(2)).join(','),
      '->',mx.map(x=>+x.toFixed(2)).join(','))
  }

console.log('== skins ==')
for(const skin of root.listSkins()){
  const joints=skin.listJoints()
  console.log('joints:',joints.length)
  console.log(' names:',joints.map(j=>j.getName()).join(' '))
  const pos=joints.map(j=>{
    const m=world.get(j)
    return m?new T.Vector3().setFromMatrixPosition(m):null
  })
  if(pos.every(Boolean)){
    const ys=pos.map(p=>p.y),xs=pos.map(p=>p.x)
    const minY=Math.min(...ys),maxY=Math.max(...ys)
    const spanX=Math.max(...xs)-Math.min(...xs)
    const H=maxY-minY
    console.log(' skeleton height',H.toFixed(2),'arm span',spanX.toFixed(2),
      'span/H',(spanX/H).toFixed(2),
      spanX/H>1.2?'(T-POSE)':spanX/H>.8?'(A-ish)':'(arms down)')
    const named=joints.map((j,i)=>[j.getName(),pos[i]])
    for(const key of ['hips','pelvis','root','foot_l','foot_r','LeftFoot','RightFoot','head'])
      for(const [nm,p] of named)if(nm.toLowerCase()===key)
        console.log('  '+nm,'y='+p.y.toFixed(3))
  }
}
console.log('== materials ==')
console.log(root.listMaterials().map(m=>m.getName()).join(', '))
