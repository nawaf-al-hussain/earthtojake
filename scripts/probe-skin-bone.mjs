// The decisive probe: skin-vs-bone disagreement, per pack, per slot.
// The pack's vertices live in the rip's own bind frame; the game's bones
// sit at the canonical rest. A vertex weighted to bone b renders, at any
// pose t, at B(t)·IBM_b·v — its offset from the bone is FIXED by the bind.
// If the rip's authored mesh pose disagrees with its bind skeleton, every
// vertex rides a rigid offset from the bone that drives it: the arm skin
// hangs below the arm bones (arms read stiff/wrong), and the web, drawn
// from the hand bone's origin, floats off the visual hand.
// Measure: skinned-at-rest centroid of each slot's dominant skin vs the
// bone's own node position, both in game frame. Left and right, plus the
// per-slot vertex counts. Natives (spider/gwen/alexross/miles) as baseline.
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
const SLOTS=['shoulder','upperarm','lowerarm','hand',
  'thumb_01','thumb_02','thumb_03','index_01','index_02','middle_01','middle_02',
  'ring_01','ring_02','pinky_01','pinky_02',
  'upperleg','lowerleg','foot','ball']
const rows=[]
for(const f of readdirSync(PEOPLE).filter(f=>f.endsWith('.bin')).sort()){
  let doc
  try{doc=await loadPack(PEOPLE+'/'+f)}catch(e){console.log(f,'unreadable',String(e).slice(0,80));continue}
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
  // per slot, both sides: skinned-at-rest centroid (dominant-weight verts)
  // p' = I·v + t_bone per bone (the node matrices are pure translations),
  // summed over the vertex's own weights, attributed to its dominant bone.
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
      for(let r=0;r<3;r++)
        sk[r]+=w*(I[r]*vn[0]+I[4+r]*vn[1]+I[8+r]*vn[2]+I[12+r]+b[r])
    }
    const key=names[dom]
    let a=acc.get(key)
    if(!a){a={x:0,y:0,z:0,n:0};acc.set(key,a)}
    a.x+=sk[0];a.y+=sk[1];a.z+=sk[2];a.n++
  }
  const stat=side=>{
    const out={}
    for(const base of SLOTS){
      const name=base+'_'+side
      const a=acc.get(name),b=W[name]
      if(!a||!b){out[base]=null;continue}
      const cx=a.x/a.n,cy=a.y/a.n,cz=a.z/a.n
      out[base]={n:a.n,d:Math.hypot(cx-b[0],cy-b[1],cz-b[2]),off:[cx-b[0],cy-b[1],cz-b[2]]}
    }
    return out
  }
  const L=stat('l'),R=stat('r')
  rows.push({id:f.replace('.bin',''),L,R})
}

// Report: per pack, the arm/hand chain's skin-vs-bone offset L/R, worst first.
const armOf=p=>{
  const w=(s,base)=>s[base]?+s[base].d.toFixed(3):-1
  return {L:w(p.L,'hand'),R:w(p.R,'hand'),
    uaL:w(p.L,'upperarm'),uaR:w(p.R,'upperarm'),
    laL:w(p.L,'lowerarm'),laR:w(p.R,'lowerarm')}
}
const enriched=rows.map(p=>({id:p.id,...armOf(p),
  handNL:p.L.hand?.n??0,handNR:p.R.hand?.n??0}))
enriched.sort((a,b)=>Math.max(b.L,b.R)-Math.max(a.L,a.R))
console.log('== skin-vs-bone offset of the arm chain (m), top 30 ==')
console.log('id'.padEnd(34),'handL/R','upperarmL/R','lowerarmL/R','handVertsL/R')
for(const r of enriched.slice(0,30))
  console.log(r.id.padEnd(34),
    (r.L+'/'+r.R).padEnd(16),(r.uaL+'/'+r.uaR).padEnd(16),(r.laL+'/'+r.laR).padEnd(16),
    r.handNL+'/'+r.handNR)
console.log('\n== natives ==')
for(const r of enriched.filter(r=>['spider','gwen','alexross','miles'].includes(r.id)))
  console.log(r.id.padEnd(34),(r.L+'/'+r.R).padEnd(16),(r.uaL+'/'+r.uaR).padEnd(16),(r.laL+'/'+r.laR).padEnd(16),r.handNL+'/'+r.handNR)
writeFileSync('out/skin-bone-offset.json',JSON.stringify(rows.map(({id,L,R})=>({id,
  L:Object.fromEntries(Object.entries(L).map(([k,v])=>[k,v?{n:v.n,d:+v.d.toFixed(4)}:null])),
  R:Object.fromEntries(Object.entries(R).map(([k,v])=>[k,v?{n:v.n,d:+v.d.toFixed(4)}:null]))})),null,1))
console.log('\nrows -> out/skin-bone-offset.json')
