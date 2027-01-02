// The owner's verdict after deploy #59: "the right hands of these models
// are large". The bind audit proves the rebuilt skeleton against the
// rip's own bind — it cannot see a skeleton-vs-MESH disagreement, a
// per-side pose difference in the source bind, or a re-home that pulled
// forearm skin onto the hand slot. This probe measures, per pack, in the
// pack's own bytes:
//   (1) mirror asymmetry of the rebuilt rest skeleton — every _l/_r pair,
//       worst offenders first (a symmetric A-pose rip must mirror);
//   (2) per finger slot and hand slot, the distance from the bone to the
//       centroid of the skin actually weighted to it, LEFT vs RIGHT —
//       the skin must cluster at its bone; a slot whose skin centroid
//       sits far away on one side only is the visible defect;
//   (3) the wrist disc radius .16*|hand-lowerarm| per side — the rope
//       re-home's reach, which must also mirror.
import {readFileSync,readdirSync,writeFileSync} from 'node:fs'
import {Document,NodeIO} from '@gltf-transform/core'
import {ALL_EXTENSIONS} from '@gltf-transform/extensions'
import {MeshoptEncoder,MeshoptDecoder} from 'meshoptimizer'

const PEOPLE=process.argv[2]??'out/people'
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder})
await Promise.all([MeshoptEncoder.ready,MeshoptDecoder.ready])

const V=(x,y,z)=>({x,y,z})
const sub=(a,b)=>V(a.x-b.x,a.y-b.y,a.z-b.z)
const len=a=>Math.hypot(a.x,a.y,a.z)
const add=(a,b)=>V(a.x+b.x,a.y+b.y,a.z+b.z)
const mul=(a,s)=>V(a.x*s,a.y*s,a.z*s)

async function loadPack(file){
  const bytes=readFileSync(file)
  const n=bytes.readUInt32LE(0)
  const {descriptor}=JSON.parse(bytes.subarray(4,4+n).toString())
  // Rebuild a GLB for gltf-transform.
  const jsonChunk=Buffer.from(JSON.stringify(descriptor))
  const jPad=(4-jsonChunk.length%4)%4
  const bin=bytes.subarray(4+n)
  const bPad=(4-bin.length%4)%4
  const total=12+8+jsonChunk.length+jPad+8+bin.length+bPad
  const glb=Buffer.alloc(total)
  glb.writeUInt32LE(0x46546C67,0);glb.writeUInt32LE(2,4);glb.writeUInt32LE(total,8)
  glb.writeUInt32LE(jsonChunk.length+jPad,12);glb.writeUInt32LE(0x4E4F534A,16)
  jsonChunk.copy(glb,20);glb.fill(0x20,20+jsonChunk.length,20+jsonChunk.length+jPad)
  const bs=20+jsonChunk.length+jPad
  glb.writeUInt32LE(bin.length+bPad,bs);glb.writeUInt32LE(0x004E4942,bs+4)
  bin.copy(glb,bs+8);glb.fill(0,bs+8+bin.length,bs+8+bin.length+bPad)
  return await io.readBinary(glb)
}

const FINGERS=['thumb','index','middle','ring','pinky']
const slotNames=side=>['hand_'+side,'lowerarm_'+side,
  ...FINGERS.flatMap(f=>[f+'_01_'+side,f+'_02_'+side,f+'_03_'+side,f+'_end_'+side])]

const rows=[]
const files=readdirSync(PEOPLE).filter(f=>f.endsWith('.bin')).sort()
for(const f of files){
  let doc
  try{doc=await loadPack(PEOPLE+'/'+f)}catch(e){console.log(f,'unreadable',String(e).slice(0,80));continue}
  const root=doc.getRoot()
  const skin=root.listSkins()[0]
  if(!skin){continue}
  const joints=skin.listJoints()
  const names=joints.map(j=>j.getName())
  const parentOf=new Map()
  for(const j of joints){const p=j.getParentNode();if(p)parentOf.set(j,p)}
  const W={}
  for(const j of joints){
    const chain=[];let cur=j
    while(cur){chain.unshift(cur);cur=parentOf.get(cur)}
    let acc=V(0,0,0)
    for(const nd of chain){const t=nd.getTranslation();acc=add(acc,V(t[0],t[1],t[2]))}
    W[j.getName()]=acc
  }
  const mesh=root.listMeshes()[0]
  const prim=mesh.listPrimitives()[0]
  const pos=prim.getAttribute('POSITION').getArray()
  const ji=prim.getAttribute('JOINTS_0').getArray()
  const wt=prim.getAttribute('WEIGHTS_0').getArray()
  const idxOf=Object.fromEntries(names.map((n,i)=>[n,i]))
  const count=pos.length/3
  // skin-weighted centroid per slot + max reach
  const acc=new Map()
  for(let v=0;v<count;v++){
    for(let k=0;k<4;k++){
      const w=wt[v*4+k]
      if(w<=0)continue
      const name=names[ji[v*4+k]]
      let a=acc.get(name)
      if(!a){a={cx:0,cy:0,cz:0,wsum:0,far:0};acc.set(name,a)}
      a.cx+=pos[v*3]*w;a.cy+=pos[v*3+1]*w;a.cz+=pos[v*3+2]*w;a.wsum+=w
    }
  }
  // mirror asymmetry of the skeleton
  let worstMirror=null
  const mirrorPairs=['upperarm','lowerarm','hand','thumb_01','index_01','middle_01','ring_01','pinky_01','thumb_03','index_03','pinky_03','foot','ball','upperleg','shoulder']
  for(const base of mirrorPairs){
    const l=W[base+'_l'],r=W[base+'_r']
    if(!l||!r)continue
    const err=len(sub(l,V(-r.x,r.y,r.z)))
    if(!worstMirror||err>worstMirror.err)worstMirror={base,err}
  }
  // per-slot skin centroid distance, L vs R
  const slotStat=side=>{
    const out={}
    for(const name of slotNames(side)){
      const a=acc.get(name)
      if(!a||a.wsum<=0){out[name]=null;continue}
      const c=V(a.cx/a.wsum,a.cy/a.wsum,a.cz/a.wsum)
      const b=W[name]
      out[name]={d:len(sub(c,b)),n:a.wsum}
    }
    return out
  }
  const L=slotStat('l'),R=slotStat('r')
  // the finger slots' worst skin-to-bone distance per side, and the hand slot
  const worst=side=>{
    let w=null
    for(const [name,st] of Object.entries(side==='l'?L:R)){
      if(!st||name.startsWith('lowerarm'))continue
      if(!w||st.d>w.d)w={name,d:st.d}
    }
    return w
  }
  const disc=side=>{
    const h=W['hand_'+side],fa=W['lowerarm_'+side]
    return h&&fa?.16*len(sub(h,fa)):null
  }
  const wl=worst('l'),wr=worst('r')
  rows.push({id:f.replace('.bin',''),
    mirror:worstMirror?+worstMirror.err.toFixed(3):null,mirrorAt:worstMirror?.base,
    handL:L['hand_l']?+L['hand_l'].d.toFixed(3):null,
    handR:R['hand_r']?+R['hand_r'].d.toFixed(3):null,
    worstL:wl?wl.name+' '+wl.d.toFixed(3):null,
    worstR:wr?wr.name+' '+wr.d.toFixed(3):null,
    discL:disc('l')?+disc('l').toFixed(3):null,discR:disc('r')?+disc('r').toFixed(3):null})
}

// Report: the right-vs-left asymmetry in the worst finger-slot skin drift,
// sorted by the right side's absolute drift.
rows.sort((a,b)=>{
  const d=x=>x.worstR?+x.worstR.split(' ')[1]:-1
  return d(b)-d(a)
})
console.log('== worst RIGHT-side skin-to-bone drift (m), top 25 ==')
for(const r of rows.slice(0,25))
  console.log(r.id.padEnd(34),'R',String(r.worstR).padEnd(22),'L',String(r.worstL).padEnd(22),
    'mirror',r.mirror,'@'+r.mirrorAt,'handL',r.handL,'handR',r.handR,'disc',r.discL+'/'+r.discR)
console.log('\n== mirror asymmetry of the rest skeleton, top 15 ==')
const byMirror=[...rows].sort((a,b)=>(b.mirror??-1)-(a.mirror??-1))
for(const r of byMirror.slice(0,15))
  console.log(r.id.padEnd(34),'mirror',r.mirror,'@'+r.mirrorAt,'disc',r.discL+'/'+r.discR)
writeFileSync('out/hand-symmetry.json',JSON.stringify(rows,null,1))
console.log('\nrows -> out/hand-symmetry.json')
