// Which way does turn(Z,+) curl each hand? Compute, per pack, per side:
//   ext  = hand->index_01 direction (finger extension, in the rig rest frame)
//   fan  = index_01->pinky_01 (across the knuckles)
//   palm = cross(ext, fan), sign-checked so the THUMB sits on the palm side
//          (thumb_01 - hand . palm > 0, else flip)
// Then the curl axis that bends the fingers INTO the palm is
// n = normalize(palm x ext); the code uses +Z for BOTH sides.
// Report n.z per side: +1 means the shipped sign is right for that side,
// -1 means that side's fingers bend out of the palm (the starfish hand).
import {readFileSync,readdirSync} from 'node:fs'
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
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]]
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
const norm=a=>{const l=Math.hypot(...a);return l?[a[0]/l,a[1]/l,a[2]/l]:a}

const tally={L:{plus:0,minus:0},R:{plus:0,minus:0}}
const lines=[]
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
  const row={id:f.replace('.bin','')}
  for(const [S,side] of [['L','l'],['R','r']]){
    const hand=W['hand_'+side],ix=W['index_01_'+side],pk=W['pinky_01_'+side],th=W['thumb_01_'+side],md=W['middle_01_'+side]
    if(!hand||!ix||!pk||!th){row[S]='missing';continue}
    const ext=norm(sub(ix,hand))
    const fan=sub(pk,ix)
    let palm=norm(cross(ext,fan))
    // the thumb must sit on the palm side: the thumb's offset from the
    // index->pinky line, dotted with the palm normal
    if(dot(sub(th,hand),palm)<0)palm=palm.map(v=>-v)
    const n=norm(cross(palm,ext)) // curl axis: rotates ext toward -palm
    row[S]={nz:+n[2].toFixed(2),palm:palm.map(v=>+v.toFixed(2)),extOK:+ext[0].toFixed(2)}
    if(n[2]>0)tally[S].plus++;else tally[S].minus++
  }
  lines.push(row)
}
console.log('sample packs:')
for(const r of ['spidervenom','agent-venom','mania','agent-anti-venom','gwenom','black-cat','spider','gwen'].map(s=>lines.find(x=>x.id===s)).filter(Boolean))
  console.log(r.id.padEnd(20),'L',{nz:r.L.nz,ext_x:r.L.extOK},'R',{nz:r.R.nz,ext_x:r.R.extOK})
console.log('\ntally of curl-axis nz sign per side (needs +Z to curl into the palm):')
console.log('LEFT : +Z',tally.L.plus,' -Z',tally.L.minus)
console.log('RIGHT: +Z',tally.R.plus,' -Z',tally.R.minus)
