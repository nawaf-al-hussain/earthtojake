// Skin the pack's mesh at a driven pose and name the bones the stretched
// vertices follow. The warp shows as red membranes from the shoulders: this
// finds which weight slots produce them.
import {readFile} from 'node:fs/promises'
import * as T from 'three'
import {movement} from '../src/player/movement.js'
import {tree,names} from '../src/crowd/rig-layout.js'
import {MeshoptDecoder} from 'meshoptimizer'

await MeshoptDecoder.ready
const pack=await readFile('out/people/spider.bin')
const n=pack.readUInt32LE(0)
const {descriptor}=JSON.parse(pack.subarray(4,4+n).toString())
const bin=pack.subarray(4+n)

// Decode one accessor (meshopt-compressed or plain).
async function readAccessor(acc){
  const bv=descriptor.bufferViews[acc.bufferView]
  const comp={SCALAR:1,VEC2:2,VEC3:3,VEC4:4,MAT4:16}[acc.type]
  const bytes={5120:1,5121:1,5122:2,5123:2,5125:4,5126:4}[acc.componentType]
  const count=acc.count
  let src
  const ext=bv.extensions?.EXT_meshopt_compression
  if(ext){
    const data=bin.subarray(ext.byteOffset??0,(ext.byteOffset??0)+ext.byteLength)
    const size=count*comp*bytes
    const target=new Uint8Array(size)
    const mode={ATTRIBUTES:'ATTRIBUTES',INDICES:'INDICES'}[ext.mode]??'ATTRIBUTES'
    const filter=ext.filter??'NONE'
    MeshoptDecoder.decodeGltfBuffer(target,count,comp*bytes,data,mode,filter)
    src=target
  }else{
    src=bin.subarray((bv.byteOffset??0)+(acc.byteOffset??0),count*comp*bytes)
  }
  const norm=acc.normalized
  const scale=den=>{
    if(!norm)return new Float32Array(src.buffer,src.byteOffset,src.length/den)
    const raw=den===2?new Int16Array(src.buffer,src.byteOffset,src.length/2)
      :den===1?new Int8Array(src.buffer,src.byteOffset,src.length)
      :new Int32Array(src.buffer,src.byteOffset,src.length/(den===4?4:1))
    const top=Math.max(...raw), max=top>0?top:1
    return Float32Array.from(raw,v=>v/max)
  }
  if(acc.componentType===5126)return new Float32Array(src.buffer,src.byteOffset,src.length/4)
  if(acc.componentType===5123&&!norm)return new Uint16Array(src.buffer,src.byteOffset,src.length/2)
  if(acc.componentType===5121&&!norm)return new Uint8Array(src.buffer,src.byteOffset,src.length)
  if(acc.componentType===5125&&!norm)return new Uint32Array(src.buffer,src.byteOffset,src.length)
  if(norm)return scale(bytes)
  throw Error('componentType '+acc.componentType)
}

const mesh=descriptor.meshes[0].primitives[0]
const pos=await readAccessor(descriptor.accessors[mesh.attributes.POSITION])
const idx=await readAccessor(descriptor.accessors[mesh.attributes.JOINTS_0])
const wt=await readAccessor(descriptor.accessors[mesh.attributes.WEIGHTS_0])
const count=descriptor.accessors[mesh.attributes.POSITION].count
console.log('vertices',count,'weight slots',idx.length/4)

// Skeleton.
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
// The pack's own inverse binds (what three would load).
const skin=descriptor.skins[0]
const ibm=await readAccessor(descriptor.accessors[skin.inverseBindMatrices])
const bind=skin.joints.map((_,i)=>new T.Matrix4().fromArray(ibm,i*16).invert())
const table={bones,bind}

const u=v=>({value:v})
const uniforms={time:u(0),wind:u(.65),night:u(0),lit:u(1),
  look:u(new T.Vector4()),motion:u(new T.Vector4()),
  recognition:u(new T.Vector3()),flow:u(new T.Vector3()),
  curlLag:u(new T.Vector3()),damp:u(new T.Vector2(-1e4,0))}
const feet=[new T.Vector3(),new T.Vector3()],eyes=new T.Vector3()
const animate=movement({table,root,uniforms,feet,eyes})

// Drive to the ready crouch, the pose the wings appear in.
for(let i=0;i<90;i++)animate(i/60,1/60,0,i===0,
  {mode:'ground',move:null,velocity:new T.Vector3(),windup:false,dive:false,impact:0,paused:false})
root.updateMatrixWorld(true)

// Skin every vertex, find the stretched ones, name their weight bones.
const hipW=new T.Vector3()
bones[names.indexOf('hip')].getWorldPosition(hipW)
const boneW=bind.map((m,i)=>new T.Matrix4().copy(bones[i].matrixWorld).multiply(m))
const out=new T.Vector3()
const badBySlot={},badBones={},badW={}
let worst=0,worstV=-1
for(let v=0;v<count;v++){
  out.set(0,0,0)
  for(let k=0;k<4;k++){
    const w=wt[v*4+k];if(w===0)continue
    const j=idx[v*4+k]
    out.addScaledVector(new T.Vector3(
      pos[v*3],pos[v*3+1],pos[v*3+2]).applyMatrix4(boneW[j]),w)
  }
  const d=out.distanceTo(hipW)
  if(d>worst){worst=d;worstV=v}
  if(d>1.25){
    for(let k=0;k<4;k++){
      const w=wt[v*4+k];if(w===0)continue
      const j=idx[v*4+k]
      badBones[bones[j].name]=(badBones[bones[j].name]??0)+1
    }
  }
}
console.log('worst vertex dist',worst.toFixed(2),'m from hips')
console.log('stretched vertices by bone:',badBones)
