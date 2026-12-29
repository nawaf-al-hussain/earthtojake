// Geometry sweep across the whole roster: the per-pack numbers the leg and
// arm solvers read from the normalized bind (chain lengths, socket offsets,
// pelvis height) — the same build the page and probe-stiffness use. Claude's
// second fix candidate was metric IK targets on differently sized limbs
// (pelvis spread .612-1.12 across the imported cast); this sweep sizes the
// actual spread on the current packs.
import {readFile,readdir,writeFile} from 'node:fs/promises'
import {NodeIO} from '@gltf-transform/core'
import {ALL_EXTENSIONS} from '@gltf-transform/extensions'
import {MeshoptEncoder,MeshoptDecoder} from 'meshoptimizer'
import * as T from 'three'
import {tree,names} from '../src/crowd/rig-layout.js'
import {normalizeBind} from '../src/player/bind-normalize.mjs'

await Promise.all([MeshoptEncoder.ready,MeshoptDecoder.ready])
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder})
const Q=()=>new T.Quaternion(), V=()=>new T.Vector3()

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

const ids=process.argv.slice(2).length?process.argv.slice(2)
  :(await readdir('out/people')).filter(f=>f.endsWith('.bin')).map(f=>f.slice(0,-4))
const rows=[]
for(const id of ids){
  try{
    const doc=await io.readBinary(glb(await readFile('out/people/'+id+'.bin')))
    const root=doc.getRoot()
    const skin=root.listSkins()[0]
    const skinJoints=skin.listJoints()
    const jointNames=skinJoints.map(n=>n.getName())
    const translations=new Map()
    for(const n of root.listNodes())if(n.getTranslation())translations.set(n.getName(),n.getTranslation())
    const bones=jointNames.map(name=>{
      const b=new T.Bone();b.name=name
      const tr=translations.get(name)
      if(tr&&tr.some(v=>v!==0))b.position.fromArray(tr)
      return b
    })
    for(const i of bones.keys()){
      const [parent]=tree[jointNames[i]]
      if(parent)bones[jointNames.indexOf(parent)].add(bones[i])
    }
    const ibm=skin.getInverseBindMatrices().getArray()
    const inverses=skinJoints.map((_,i)=>new T.Matrix4().fromArray(ibm,i*16))
    const bind=inverses.map(m=>m.clone().invert())
    normalizeBind(bones,bind,inverses)
    const gi=Object.fromEntries(names.map((n,i)=>[n,i]))
    const bp=i=>{const p=V();bind[i].decompose(p,Q(),V());return p}
    const bindY=name=>bp(gi[name]).y
    const ground=Math.min(...['foot_l','foot_r','ball_l','ball_r'].map(bindY))
    const hipY=bindY('hip')
    const upper=bp(gi.upperleg_l).distanceTo(bp(gi.lowerleg_l))
    const lower=bp(gi.lowerleg_l).distanceTo(bp(gi.foot_l))
    const socket=bp(gi.hip).distanceTo(bp(gi.upperleg_l))
    const armU=bp(gi.upperarm_l).distanceTo(bp(gi.lowerarm_l))
    const armL=bp(gi.lowerarm_l).distanceTo(bp(gi.hand_l))
    rows.push({id,pelvisY:+(hipY-ground).toFixed(3),legReach:+(upper+lower).toFixed(3),
      socket:+socket.toFixed(3),armReach:+(armU+armL).toFixed(3)})
  }catch(e){rows.push({id,error:String(e).slice(0,80)})}
}
rows.sort((a,b)=>(a.pelvisY??9)-(b.pelvisY??9))
console.log('packs:',rows.length,'— sorted by pelvis height (runtime bind units)')
const stats=k=>{
  const v=rows.map(r=>r[k]).filter(x=>typeof x==='number').sort((a,b)=>a-b)
  const q=p=>v[Math.floor(p*(v.length-1))]
  return 'min '+v[0].toFixed(3)+'  p05 '+q(.05).toFixed(3)+'  median '+q(.5).toFixed(3)
    +'  p95 '+q(.95).toFixed(3)+'  max '+v.at(-1).toFixed(3)+'  (n '+v.length+')'
}
for(const k of ['pelvisY','legReach','socket','armReach'])console.log(k.padEnd(10),stats(k))
console.log('\nshortest five:',rows.slice(0,5).map(r=>r.id+' '+r.pelvisY).join(' | '))
console.log('tallest five:',rows.slice(-5).map(r=>r.id+' '+r.pelvisY).join(' | '))
const nat=rows.filter(r=>['spider','gwen','ghost','iron','miles'].includes(r.id))
console.log('native refs:',nat.map(r=>r.id+' pelvis '+r.pelvisY+' legs '+r.legReach+' arms '+r.armReach).join(' | '))
await writeFile('out/probe-geometry-sweep.json',JSON.stringify({at:new Date().toISOString(),rows},null,1))
console.log('\nfull table -> out/probe-geometry-sweep.json')
