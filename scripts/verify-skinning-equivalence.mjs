// The ground-truth verification: the re-baked pack's bone world rotations
// must equal the source archive's joint world turns relative to bind (the
// exact linear-blend-skinning equivalence), for every clip, bone and key.
import {NodeIO} from '@gltf-transform/core'
import {ALL_EXTENSIONS} from '@gltf-transform/extensions'
import {MeshoptEncoder,MeshoptDecoder} from 'meshoptimizer'
import * as T from 'three'
import {readFileSync} from 'node:fs'

await Promise.all([MeshoptEncoder.ready,MeshoptDecoder.ready])
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder})
const toGLB=pack=>{
  const jlen=pack.readUInt32LE(0)
  const desc=JSON.parse(pack.subarray(4,4+jlen).toString('utf8')).descriptor
  const bin=pack.subarray(4+jlen)
  const jc=Buffer.from(JSON.stringify(desc),'utf8')
  const jp=Buffer.alloc((4-jc.length%4)%4,0x20)
  const bp=Buffer.concat([bin,Buffer.alloc((4-bin.length%4)%4)])
  const glb=Buffer.alloc(20+jc.length+jp.length+8+bp.length)
  glb.write('glTF',0,'ascii');glb.writeUInt32LE(2,4);glb.writeUInt32LE(glb.length,8)
  glb.writeUInt32LE(jc.length+jp.length,12);glb.write('JSON',16,'ascii')
  jc.copy(glb,20);jp.copy(glb,20+jc.length)
  glb.writeUInt32LE(bp.length,20+jc.length+jp.length)
  glb.write('BIN\0',20+jc.length+jp.length+4,'ascii')
  bp.copy(glb,20+jc.length+jp.length+8)
  return glb
}
const q=(...a)=>new T.Quaternion(...a)
const mul=(a,b)=>new T.Quaternion().multiplyQuaternions(a,b)
const inv=a=>new T.Quaternion().copy(a).invert()
const ang=(a,b)=>{const d=Math.abs(a.dot(b));return 2*Math.acos(Math.min(1,d))*180/Math.PI}

const src=await io.read('out/scans/spiderman/spiderman-animations.gltf')
const sroot=src.getRoot()
const sNodes=sroot.listNodes()
const byNode=n=>sNodes.find(x=>x.getName()===n)
const chainOf=n=>{const ch=[];let cur=byNode(n);while(cur){ch.unshift(cur);cur=cur.getParentNode()}return ch}
const chainCache=new Map()
const chain=n=>{if(!chainCache.has(n))chainCache.set(n,chainOf(n));return chainCache.get(n)}

const MAP={hip:'Bip001_Pelvis',spine_01:'Bip001_Spine',spine_02:'Bip001_Spine1',
  spine_03:'Bip001_Spine2',neck:'Bip001_Neck',head:'Bip001_Head'}
for(const [side,x] of [['l',1],['r',-1]]){
  MAP['shoulder_'+side]='Bip001_'+(side==='l'?'L':'R')+'_Clavicle'
  MAP['upperarm_'+side]='Bip001_'+(side==='l'?'L':'R')+'_UpperArm'
  MAP['lowerarm_'+side]='Bip001_'+(side==='l'?'L':'R')+'_ForeTwist'
  MAP['hand_'+side]='Bip001_'+(side==='l'?'L':'R')+'_Hand'
  MAP['upperleg_'+side]='Bip001_'+(side==='l'?'L':'R')+'_Thigh'
  MAP['lowerleg_'+side]='Bip001_'+(side==='l'?'L':'R')+'_Calf'
  MAP['foot_'+side]='Bip001_'+(side==='l'?'L':'R')+'_Foot'
  MAP['ball_'+side]='Bip001_'+(side==='l'?'L':'R')+'_Toe0'
}

const NEW=await io.readBinary(toGLB(readFileSync('out/people/spider.bin')))
const nodes=NEW.getRoot().listNodes()
const nodeByName=n=>nodes.find(x=>x.getName()===n)
const layoutChainCache=new Map()
const layoutChain=n=>{
  if(!layoutChainCache.has(n)){
    const ch=[];let cur=nodeByName(n)
    while(cur){ch.unshift(cur);cur=cur.getParentNode()}
    layoutChainCache.set(n,ch)
  }
  return layoutChainCache.get(n)
}

const worst={a:0,who:''},fails=[]
let checked=0
for(const anim of NEW.getRoot().listAnimations()){
  const name=anim.getName().slice('asm2-'.length)
  const sanim=sroot.listAnimations().find(a=>a.getName()===name)
  if(!sanim){fails.push(name+': source missing');continue}
  const packCurves=new Map()
  for(const c of anim.listChannels()){
    if(c.getTargetPath()!=='rotation')continue
    const s=c.getSampler(),norm=s.getOutput().getNormalized()
    packCurves.set(c.getTargetNode().getName(),
      {times:s.getInput().getArray(),vals:s.getOutput().getArray(),norm,d:1/32767})
  }
  for(const [bone,cv] of packCurves){
    const bip=MAP[bone]
    if(!bip){fails.push(name+'/'+bone+': no mapping');continue}
    let bindAcc=q(0,0,0,1)
    for(const nd of chain(bip))bindAcc=mul(bindAcc,q(...nd.getRotation()))
    for(let i=0;i<cv.times.length;i++){
      const t=cv.times[i]
      let acc=q(0,0,0,1)
      for(const nd of chain(bip)){
        const c2=sanim.listChannels().find(c=>c.getTargetNode()===nd&&c.getTargetPath()==='rotation')
        const lv=c2?(()=>{const s=c2.getSampler(),ts=s.getInput().getArray(),o=s.getOutput().getArray()
          const at=k=>q(o[k*4],o[k*4+1],o[k*4+2],o[k*4+3])
          if(ts.length===1||t<=ts[0])return at(0)
          const last=ts.length-1
          if(t>=ts[last])return at(last)
          let k=0;while(k<last&&ts[k+1]<t)k++
          return new T.Quaternion().slerpQuaternions(at(k),at(k+1),(t-ts[k])/(ts[k+1]-ts[k]||1))})():q(...nd.getRotation())
        acc=mul(acc,lv)
      }
      const relWorld=mul(acc,inv(bindAcc))
      let lacc=q(0,0,0,1)
      for(const nd of layoutChain(bone)){
        const c2=packCurves.get(nd.getName())
        const lv=c2?(()=>{const at=k=>{const o=c2.vals,d=c2.d
          return q(o[k*4]*d,o[k*4+1]*d,o[k*4+2]*d,o[k*4+3]*d)}
          const ts=c2.times
          if(ts.length===1||t<=ts[0])return at(0)
          const last=ts.length-1
          if(t>=ts[last])return at(last)
          let k=0;while(k<last&&ts[k+1]<t)k++
          return new T.Quaternion().slerpQuaternions(at(k),at(k+1),(t-ts[k])/(ts[k+1]-ts[k]||1))})():q(0,0,0,1)
        lacc=mul(lacc,lv)
      }
      const a=ang(lacc,relWorld)
      checked++
      if(a>worst.a){worst.a=a;worst.who=name+'/'+bone+'@'+t.toFixed(3)}
      if(a>2&&fails.length<12)fails.push(name+'/'+bone+'@'+t.toFixed(2)+': '+a.toFixed(1)+'°')
    }
  }
}
console.log('checked',checked,'bone keys across',NEW.getRoot().listAnimations().length,'clips')
console.log('worst skinning deviation:',worst.a.toFixed(3)+'° at',worst.who)
console.log('failures >2°:',fails.length?fails.slice(0,12).join(' | '):'NONE')
