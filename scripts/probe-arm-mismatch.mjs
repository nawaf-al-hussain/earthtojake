// The arm's angular mismatch: the direction the BONE chain points
// (shoulder->hand, node positions) vs the direction the SKIN hangs
// (shoulder-dominant skin centroid -> hand-dominant skin centroid), both
// computed at rest, per side. Degrees. The natives as baseline.
import {readFileSync,readdirSync,writeFileSync} from 'node:fs'
import {NodeIO} from '@gltf-transform/core'
import {ALL_EXTENSIONS} from '@gltf-transform/extensions'
import {MeshoptEncoder,MeshoptDecoder} from 'meshoptimizer'

const PEOPLE=process.argv[2]??'out/people'
await Promise.all([MeshoptEncoder.ready,MeshoptDecoder.ready])
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder})

async function loadPack(file){
  const bytes=readFileSync(file)
  const n=bytes.readUInt32LE(0)
  const {descriptor}=JSON.parse(bytes.subarray(4,4+n).toString())
  const bin=bytes.subarray(4+n)
  const jsonChunk=Buffer.from(JSON.stringify(descriptor))
  const jPad=(4-jsonChunk.length%4)%4,bPad=(4-bin.length%4)%4
  const total=12+8+jsonChunk.length+jPad+8+bin.length+bPad
  const glb=Buffer.alloc(total)
  glb.writeUInt32LE(0x46546C67,0);glb.writeUInt32LE(2,4);glb.writeUInt32LE(total,8)
  glb.writeUInt32LE(jsonChunk.length+jPad,12);glb.writeUInt32LE(0x4E4F534A,16)
  jsonChunk.copy(glb,20);glb.fill(0x20,20+jsonChunk.length,20+jsonChunk.length+jPad)
  const bs=20+jsonChunk.length+jPad
  glb.writeUInt32LE(bin.length+bPad,bs);glb.writeUInt32LE(0x004E4942,bs+4)
  bin.copy(glb,bs+8)
  return await io.readBinary(glb)
}
const NRM={Int8Array:127,Int16Array:32767,Uint8Array:255,Uint16Array:65535}
const rows=[]
for(const f of readdirSync(PEOPLE).filter(f=>f.endsWith('.bin')).sort()){
  let doc
  try{doc=await loadPack(PEOPLE+'/'+f)}catch(e){continue}
  const root=doc.getRoot()
  const skin=root.listSkins()[0]
  if(!skin)continue
  const joints=skin.listJoints()
  const names=joints.map(j=>j.getName())
  const parentOf=new Map()
  for(const j of joints){const p=j.getParentNode();if(p)parentOf.set(j,p)}
  const W={}
  for(const j of joints){
    const chain=[];let cur=j
    while(cur){chain.unshift(cur);cur=parentOf.get(cur)}
    let acc=[0,0,0]
    for(const nd of chain){const t=nd.getTranslation();acc=[acc[0]+t[0],acc[1]+t[1],acc[2]+t[2]]}
    W[j.getName()]=acc
  }
  const ibm=skin.getInverseBindMatrices().getArray()
  const prim=root.listMeshes()[0].listPrimitives()[0]
  const pa=prim.getAttribute('POSITION')
  const nrm=NRM[pa.getArray().constructor.name]??1
  const pos=pa.getArray(),ji=prim.getAttribute('JOINTS_0').getArray(),wt=prim.getAttribute('WEIGHTS_0').getArray()
  const count=pa.getCount()
  const acc=new Map()
  for(let v=0;v<count;v++){
    let dom=-1,dw=0
    for(let k=0;k<4;k++){const w=wt[v*4+k];if(w>dw){dw=w;dom=ji[v*4+k]}}
    if(dom<0)continue
    const vn=[pos[v*3]/nrm,pos[v*3+1]/nrm,pos[v*3+2]/nrm]
    const sk=[0,0,0]
    for(let k=0;k<4;k++){
      const w=wt[v*4+k]/255;if(w<=0)continue
      const bi=ji[v*4+k]
      const b=W[names[bi]],I=ibm.slice(bi*16,bi*16+16)
      for(let r=0;r<3;r++)sk[r]+=w*(I[r]*vn[0]+I[4+r]*vn[1]+I[8+r]*vn[2]+I[12+r]+b[r])
    }
    const key=names[dom]
    let a=acc.get(key)
    if(!a){a={x:0,y:0,z:0,n:0};acc.set(key,a)}
    a.x+=sk[0];a.y+=sk[1];a.z+=sk[2];a.n++
  }
  const cent=name=>{const a=acc.get(name);return a?[a.x/a.n,a.y/a.n,a.z/a.n]:null}
  const ang=(u,v)=>{const d=u[0]*v[0]+u[1]*v[1]+u[2]*v[2]
    const lu=Math.hypot(...u),lv=Math.hypot(...v)
    return lu&&lv?Math.acos(Math.min(1,Math.max(-1,d/lu/lv)))*180/Math.PI:NaN}
  const sideStat=side=>{
    const shB=W['upperarm_'+side],hB=W['hand_'+side]
    const shS=cent('upperarm_'+side),hS=cent('hand_'+side)
    if(!shB||!hB||!shS||!hS)return null
    const bone=[hB[0]-shB[0],hB[1]-shB[1],hB[2]-shB[2]]
    const sk=[hS[0]-shS[0],hS[1]-shS[1],hS[2]-shS[2]]
    // same for the leg chain as a control
    const uB=W['upperleg_'+side],fB=W['lowerleg_'+side]
    const uS=cent('upperleg_'+side),fS=cent('lowerleg_'+side)
    const legB=fB&&uB?[fB[0]-uB[0],fB[1]-uB[1],fB[2]-uB[2]]:null
    const legS=fS&&uS?[fS[0]-uS[0],fS[1]-uS[1],fS[2]-uS[2]]:null
    return {arm:+ang(bone,sk).toFixed(1),
      leg:legB&&legS?+ang(legB,legS).toFixed(1):null,
      handDrop:+(hB[1]-hS[1]).toFixed(3)}
  }
  rows.push({id:f.replace('.bin',''),L:sideStat('l'),R:sideStat('r')})
}
rows.sort((a,b)=>Math.max(b.R?.arm??0,b.L?.arm??0)-Math.max(a.R?.arm??0,a.L?.arm??0))
console.log('id'.padEnd(34),'armL/R (deg)','legL/R (deg)','handDropL/R (m)')
for(const r of rows.slice(0,28))
  console.log(r.id.padEnd(34),
    (r.L?.arm+'/'+r.R?.arm).padEnd(18),
    (r.L?.leg+'/'+r.R?.leg).padEnd(18),
    (r.L?.handDrop+'/'+r.R?.handDrop))
console.log('\n== natives ==')
for(const r of rows.filter(r=>['spider','gwen','alexross','miles','miles-fn','iron','ghost'].includes(r.id)))
  console.log(r.id.padEnd(34),(r.L?.arm+'/'+r.R?.arm).padEnd(18),(r.L?.leg+'/'+r.R?.leg).padEnd(18),(r.L?.handDrop+'/'+r.R?.handDrop))
writeFileSync('out/arm-mismatch.json',JSON.stringify(rows,null,1))
console.log('\nrows -> out/arm-mismatch.json')
