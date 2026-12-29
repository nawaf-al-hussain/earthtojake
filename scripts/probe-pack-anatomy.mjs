// Pack anatomy: what each pack's skin and node set actually hold —
// the ground truth the probe builds on.
import {readFile} from 'node:fs/promises'
import {NodeIO} from '@gltf-transform/core'
import {ALL_EXTENSIONS} from '@gltf-transform/extensions'
import {MeshoptEncoder,MeshoptDecoder} from 'meshoptimizer'
import {tree,names} from '../src/crowd/rig-layout.js'

await Promise.all([MeshoptEncoder.ready,MeshoptDecoder.ready])
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder})

function glb(pack){
  const nl=pack.readUInt32LE(0)
  const {descriptor}=JSON.parse(pack.subarray(4,4+nl).toString())
  const bin=pack.subarray(4+nl)
  const jsonStr=Buffer.from(JSON.stringify(descriptor))
  const jp=Buffer.concat([jsonStr,Buffer.alloc((4-jsonStr.length%4)%4,0x20)])
  const bp=Buffer.concat([bin,Buffer.alloc((4-bin.length%4)%4)])
  const total=12+8+jp.length+8+bp.length
  const out=Buffer.alloc(total)
  out.write('glTF',0,'ascii');out.writeUInt32LE(2,4);out.writeUInt32LE(total,8)
  out.writeUInt32LE(jp.length,12);out.write('JSON',16,'ascii');jp.copy(out,20)
  const off=20+jp.length
  out.writeUInt32LE(bp.length,off);out.write('BIN\0',off+4,'ascii');bp.copy(out,off+8)
  return out
}

for(const id of process.argv.slice(2)){
  const pack=await readFile('out/people/'+id+'.bin')
  const doc=await io.readBinary(glb(pack))
  const root=doc.getRoot()
  const skin=root.listSkins()[0]
  const joints=skin.listJoints()
  const jointNames=joints.map(n=>n.getName())
  const nodes=root.listNodes().map(n=>n.getName())
  const prim=root.listMeshes()[0].listPrimitives()[0]
  const idx=prim.getAttribute('JOINTS_0').getArray()
  const wt=prim.getAttribute('WEIGHTS_0')
  const wnorm=wt.getNormalized()
  const wtArr=wnorm?Float32Array.from(wt.getArray(),w=>w/255):wt.getArray()
  const count=prim.getAttribute('POSITION').getCount()
  const used=new Set(idx)
  const perJoint={}
  for(let v=0;v<count;v++)for(let k=0;k<4;k++){
    const w=wtArr[v*4+k];if(w>0.01)perJoint[jointNames[idx[v*4+k]]]=(perJoint[jointNames[idx[v*4+k]]]??0)+1
  }
  const missing=names.filter(n=>!nodes.includes(n))
  const skinMissing=names.filter(n=>!jointNames.includes(n))
  console.log('====',id,'====')
  console.log('vertices',count,'| nodes',nodes.length,'| skin joints',joints.length)
  console.log('layout names missing from nodes:',missing.length?missing:'none')
  console.log('layout names missing from skin joints:',skinMissing.length?skinMissing.join(','):'none')
  console.log('joints with >1% weight:',Object.keys(perJoint).length)
  const sorted=Object.entries(perJoint).sort((a,b)=>b[1]-a[1])
  console.log('top bound joints:',sorted.slice(0,12).map(([n,c])=>n+':'+c).join(' '))
}
