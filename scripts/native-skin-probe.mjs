// Skin the pack's mesh at a driven pose and name the bones the stretched
// vertices follow. The warp shows as stretched membranes: this finds which
// weight slots produce them. Decodes through gltf-transform (the trusted
// path for meshopt + quantized accessors), not a hand-rolled reader.
import {readFile} from 'node:fs/promises'
import {NodeIO} from '@gltf-transform/core'
import {ALL_EXTENSIONS} from '@gltf-transform/extensions'
import {MeshoptEncoder,MeshoptDecoder} from 'meshoptimizer'
import * as T from 'three'
import {movement} from '../src/player/movement.js'
import {tree,names} from '../src/crowd/rig-layout.js'

const id=process.argv[2]??'spider'
await Promise.all([MeshoptEncoder.ready,MeshoptDecoder.ready])
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder})
// The person-pack container: u32 JSON length, {paintings,descriptor}, then
// the raw BIN data. Reassemble a GLB around the descriptor + bin so the
// trusted loader can read it.
const pack=await readFile('out/people/'+id+'.bin')
const nl=pack.readUInt32LE(0)
const {descriptor}=JSON.parse(pack.subarray(4,4+nl).toString())
const bin=pack.subarray(4+nl)
const jsonStr=Buffer.from(JSON.stringify(descriptor))
const jp=Buffer.concat([jsonStr,Buffer.alloc((4-jsonStr.length%4)%4,0x20)])
const bp=Buffer.concat([bin,Buffer.alloc((4-bin.length%4)%4)])
const total=12+8+jp.length+8+bp.length
const glb=Buffer.alloc(total)
glb.write('glTF',0,'ascii');glb.writeUInt32LE(2,4);glb.writeUInt32LE(total,8)
glb.writeUInt32LE(jp.length,12);glb.write('JSON',16,'ascii');jp.copy(glb,20)
const off=20+jp.length
glb.writeUInt32LE(bp.length,off);glb.write('BIN\0',off+4,'ascii');bp.copy(glb,off+8)
const doc=await io.readBinary(new Uint8Array(glb))
const root=doc.getRoot()
const prim=root.listMeshes()[0].listPrimitives()[0]
const posAcc=prim.getAttribute('POSITION')
const idxAcc=prim.getAttribute('JOINTS_0')
const wtAcc=prim.getAttribute('WEIGHTS_0')
if(!idxAcc||!wtAcc)throw Error('Pack has no skin attributes (JOINTS_0/WEIGHTS_0)')
const pos=posAcc.getArray()
const idx=idxAcc.getArray()
const wnorm=wtAcc.getNormalized()
const wtF=wnorm?Float32Array.from(wtAcc.getArray(),w=>w/255):wtAcc.getArray()
const count=posAcc.getCount()
console.log('vertices',count,'| normalized weights:',wnorm)

// Skeleton, exactly as the page builds it: layout tree + node translations.
const nodes=Object.fromEntries(root.listNodes().map(n=>[n.getName(),n]))
const bones=names.map(name=>{
  const b=new T.Bone();b.name=name
  const nd=nodes[name]
  if(!nd)throw Error('Pack has no node '+name)
  if(nd.getTranslation().some(v=>v!==0))b.position.fromArray(nd.getTranslation())
  return b
})
for(const b of bones){
  const [parent]=tree[b.name]
  if(parent)bones[names.indexOf(parent)].add(b)
}
const rigRoot=new T.Group();rigRoot.name='rig'
for(const b of bones)if(!b.parent||!b.parent.isBone)rigRoot.add(b)
rigRoot.updateMatrixWorld(true)
const skin=root.listSkins()[0]
const ibm=skin.getInverseBindMatrices().getArray()
const bind=skin.listJoints().map((_,i)=>new T.Matrix4().fromArray(ibm,i*16).invert())
const table={bones,bind}

const u=v=>({value:v})
const uniforms={time:u(0),wind:u(.65),night:u(0),lit:u(1),
  look:u(new T.Vector4()),motion:u(new T.Vector4()),
  recognition:u(new T.Vector3()),flow:u(new T.Vector3()),
  curlLag:u(new T.Vector3()),damp:u(new T.Vector2(-1e4,0))}
const feet=[new T.Vector3(),new T.Vector3()],eyes=new T.Vector3()
const animate=movement({table,root:rigRoot,uniforms,feet,eyes})

// Drive to the ready crouch, the pose the membranes showed in.
for(let i=0;i<90;i++)animate(i/60,1/60,0,i===0,
  {mode:'ground',move:null,velocity:new T.Vector3(),windup:false,dive:false,impact:0,paused:false})
rigRoot.updateMatrixWorld(true)

// Skin every vertex, find the stretched ones, name their weight bones.
const hipW=new T.Vector3()
bones[names.indexOf('hip')].getWorldPosition(hipW)
const boneW=bind.map((m,i)=>new T.Matrix4().copy(bones[i].matrixWorld).multiply(m))
const out=new T.Vector3(),tmp=new T.Vector3()
const badBones={}
let worst=0
for(let v=0;v<count;v++){
  out.set(0,0,0)
  for(let k=0;k<4;k++){
    const w=wtF[v*4+k];if(w===0)continue
    const j=idx[v*4+k]
    tmp.set(pos[v*3],pos[v*3+1],pos[v*3+2]).applyMatrix4(boneW[j])
    out.addScaledVector(tmp,w)
  }
  const d=out.distanceTo(hipW)
  if(d>worst)worst=d
  if(d>1.25){
    for(let k=0;k<4;k++){
      const w=wtF[v*4+k];if(w===0)continue
      const j=idx[v*4+k]
      badBones[bones[j].name]=(badBones[bones[j].name]??0)+1
    }
  }
}
console.log('worst vertex dist',worst.toFixed(2),'m from hips')
console.log('stretched vertices by bone:',Object.keys(badBones).length?
  badBones:'NONE — clean')
