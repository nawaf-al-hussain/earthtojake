// The fold's footprint across the whole roster: where each pack's skin
// mass lives by functional chain, from the pack's own JOINTS_0/WEIGHTS_0.
// The stiffness probe (probe-stiffness.mjs) found the SMU rig drive is
// native-equal on every ground state — the pack-specific defect is the
// weight DISTRIBUTION the 57→88 fold lands: mass parked on joints the
// procedural rig never articulates (clavicles, spine_01). This scan sizes
// it for all 97 packs and names the pathological ones.
//
// Chains (layout names):
//   clavicle  shoulder_l/r              — never driven (local <0.5°/s)
//   arm       upperarm/lowerarm/hand(+twists)
//   leg       upperleg/lowerleg/foot/ball(+twists)
//   spine     hip/spine_01/spine_02/spine_03
//   headneck  neck/head/jaw
//
// Two mass readings per chain: share of total weight mass (Σw), and the
// dominant-vertex share (top-weight joint). The dominant reading is what
// the eye sees — a vertex follows its top joint's frame.
//
// Usage: node scripts/probe-fold-scan.mjs [ids…]   (default: every pack)
import {readFile, readdir, writeFile} from 'node:fs/promises'
import {NodeIO} from '@gltf-transform/core'
import {ALL_EXTENSIONS} from '@gltf-transform/extensions'
import {MeshoptEncoder,MeshoptDecoder} from 'meshoptimizer'
import {names} from '../src/crowd/rig-layout.js'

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

const CHAINS={
  clavicle:['shoulder_l','shoulder_r'],
  arm:['upperarm_l','upperarm_r','lowerarm_l','lowerarm_r','hand_l','hand_r',
    'upperarm_twist_l','upperarm_twist_r','lowerarm_twist_l','lowerarm_twist_r'],
  leg:['upperleg_l','upperleg_r','lowerleg_l','lowerleg_r','foot_l','foot_r',
    'ball_l','ball_r','upperleg_twist_l','upperleg_twist_r','lowerleg_twist_l','lowerleg_twist_r'],
  spine:['hip','spine_01','spine_02','spine_03'],
  headneck:['neck','head','jaw'],
  spine01:['spine_01'],
}
const flat=Object.values(CHAINS).flat()
const chainOf=new Map()
for(const [chain,list] of Object.entries(CHAINS))for(const n of list)chainOf.set(n,chain)

const ids=process.argv.slice(2).length?process.argv.slice(2)
  :(await readdir('out/people')).filter(f=>f.endsWith('.bin')).map(f=>f.slice(0,-4))
const rows=[]
for(const id of ids){
  try{
    const pack=await readFile('out/people/'+id+'.bin')
    const doc=await io.readBinary(glb(pack))
    const root=doc.getRoot()
    const skin=root.listSkins()[0]
    const jointNames=skin.listJoints().map(n=>n.getName())
    const prim=root.listMeshes()[0].listPrimitives()[0]
    const idx=prim.getAttribute('JOINTS_0').getArray()
    const wtA=prim.getAttribute('WEIGHTS_0')
    const wnorm=wtA.getNormalized()
    const wt=wnorm?Float32Array.from(wtA.getArray(),w=>w/255):wtA.getArray()
    const count=prim.getAttribute('POSITION').getCount()
    const mass=new Array(jointNames.length).fill(0)
    const dom=new Array(jointNames.length).fill(0)
    let massTotal=0,domTotal=0
    for(let v=0;v<count;v++){
      let top=-1,topW=-1
      for(let k=0;k<4;k++){
        const w=wt[v*4+k];if(w<=0)continue
        const j=idx[v*4+k]
        mass[j]+=w
        if(w>topW){topW=w;top=j}
      }
      if(top>=0){dom[top]++;massTotal+=topW;domTotal++}
    }
    const chains={};for(const c of Object.keys(CHAINS))chains[c]={mass:0,dom:0}
    for(let j=0;j<jointNames.length;j++){
      const c=chainOf.get(jointNames[j]);if(!c)continue
      chains[c].mass+=mass[j];chains[c].dom+=dom[j]
    }
    const row={id,vertices:count,slots:jointNames.length}
    for(const [c,v] of Object.entries(chains)){
      row[c+'_mass']=massTotal?+(v.mass/massTotal*100).toFixed(1):0
      row[c+'_dom']=domTotal?+(v.dom/domTotal*100).toFixed(1):0
    }
    rows.push(row)
  }catch(e){rows.push({id,error:e.message})}
}
rows.sort((a,b)=>(b.clavicle_dom??0)-(a.clavicle_dom??0))

const NATIVE=new Set(['spider','gwen','ghost','iron','miles','alexross'])
const col=r=>String(r).padStart(6)
console.log('packs scanned:',rows.length,'| ranked by dominant-vertex clavicle share')
console.log('pack'.padEnd(30),'clav%dom  clav%mass   arm%dom   leg%dom  spine%dom  spine01%  head%dom  verts')
for(const r of rows.slice(0,40))
  console.log((r.id+(NATIVE.has(r.id)?' *':'')).padEnd(30),
    col(r.clavicle_dom),col(r.clavicle_mass),col(r.arm_dom),col(r.leg_dom),
    col(r.spine_dom),col(r.spine01_dom),col(r.headneck_dom),' ',r.vertices??r.error)
const bad=rows.filter(r=>(r.clavicle_dom??0)>5&&!NATIVE.has(r.id))
const mid=rows.filter(r=>(r.clavicle_dom??0)>3&&r.clavicle_dom<=5&&!NATIVE.has(r.id))
const natives=rows.filter(r=>NATIVE.has(r.id))
console.log('\nnative reference (dom):',natives.map(r=>r.id+' '+r.clavicle_dom+'%').join(' | '))
console.log('pathological clavicle (>5% of vertices):',bad.length,'packs —',bad.map(r=>r.id).join(', '))
console.log('borderline (3-5%):',mid.length,'packs —',mid.map(r=>r.id).join(', '))
const spine01bad=rows.filter(r=>(r.spine01_dom??0)>8&&!NATIVE.has(r.id))
console.log('spine_01-heavy (>8% of vertices):',spine01bad.length,'packs —',spine01bad.map(r=>r.id+' '+r.spine01_dom+'%').join(', '))
await writeFile('out/probe-fold-scan.json',JSON.stringify({at:new Date().toISOString(),rows},null,1))
console.log('\nfull table -> out/probe-fold-scan.json')
