// Diagnose the Spider-Man idle deformation: per-clip, per-bone measurements
// over the animation loop, for the RAW source glTF and the PACKED person
// pack (quantized). For each skin joint, at each sample:
//   - distance to its skin parent vs the same distance at rest (stretch)
//   - world height of pelvis/head, root (Bip001) translation drift
//   - largest angle jump between consecutive samples (jitter)
// plus a channel inventory (which paths each node animates, incl. scale).
//
//   node scripts/spider_idle_probe.mjs            # probe the raw source
//   node scripts/spider_idle_probe.mjs --pack     # probe the packed bin
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {NodeIO,Logger} from '@gltf-transform/core'
import {ALL_EXTENSIONS} from '@gltf-transform/extensions'
import {MeshoptEncoder,MeshoptDecoder} from 'meshoptimizer'

await Promise.all([MeshoptEncoder.ready,MeshoptDecoder.ready])
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder})
io.setLogger(new Logger(Logger.Verbosity.SILENT))

const usePack=process.argv.includes('--pack')
let doc
if(usePack){
  // The pack = u32 index length + index JSON (paintings + descriptor) + images
  // + the raw GLB binary block. Rebuild a standalone GLB: descriptor JSON with
  // one buffer covering the block, BIN chunk appended.
  const pack=await readFile('out/people/spider.bin')
  const indexLen=pack.readUInt32LE(0)
  const index=JSON.parse(pack.subarray(4,4+indexLen).toString('utf8'))
  // The pack's remainder after the index IS the GLB binary block itself
  // (no model container — scripts/pack.mjs "split").
  const block=pack.subarray(4+indexLen)
  // Decompress the fallback buffer (buffer 1) exactly as the game's decoder
  // does, then rebuild a PLAIN GLB: one buffer, all views inlined. Reading the
  // fallback pattern directly confused NodeIO's meshopt path before.
  const descriptor=index.descriptor
  const plain=[];const bvFix=[]
  let offset=0
  for(const bv of descriptor.bufferViews){
    let piece
    if(bv.buffer===0)piece=block.subarray(bv.byteOffset||0,(bv.byteOffset||0)+bv.byteLength)
    else{
      const spec=bv.extensions.EXT_meshopt_compression
      const src=block.subarray(spec.byteOffset,spec.byteOffset+spec.byteLength)
      piece=new Uint8Array(bv.byteLength)
      MeshoptDecoder.decodeGltfBuffer(piece,spec.count,spec.byteStride,src,spec.mode,spec.filter)
    }
    while(offset%4)offset++
    bvFix.push(offset)
    plain.push(piece)
    offset+=piece.length
  }
  const all=new Uint8Array(offset)
  offset=0
  for(const piece of plain){all.set(piece,offset);offset+=piece.length}
  const rebuild=JSON.parse(JSON.stringify(descriptor))
  // The views are plain now: drop the meshopt extension everywhere, or the
  // reader decompresses already-decompressed data into garbage.
  delete rebuild.extensionsUsed
  delete rebuild.extensionsRequired
  delete rebuild.extensions
  rebuild.buffers=[{byteLength:offset}]
  rebuild.bufferViews.forEach((bv,i)=>{
    delete bv.extensions
    bv.buffer=0
    bv.byteOffset=bvFix[i]
  })
  let json=Buffer.from(JSON.stringify(rebuild),'utf8')
  while(json.length%4)json=Buffer.concat([json,Buffer.from(' ')])
  let binPad=Buffer.from(all)
  while(binPad.length%4)binPad=Buffer.concat([binPad,Buffer.from([0])])
  const head=Buffer.alloc(12)
  head.write('glTF',0,'ascii');head.writeUInt32LE(2,4)
  head.writeUInt32LE(12+8+json.length+8+binPad.length,8)
  const jsonChunk=Buffer.alloc(8);jsonChunk.writeUInt32LE(json.length,0);jsonChunk.write('JSON',4,'ascii')
  const binChunk=Buffer.alloc(8);binChunk.writeUInt32LE(binPad.length,0);binChunk.write('BIN',4,'ascii')
  await mkdir('out/probe',{recursive:true})
  await writeFile('out/probe/spider-pack.glb',Buffer.concat([head,jsonChunk,json,binChunk,binPad]))
  doc=await io.read('out/probe/spider-pack.glb')
  console.log('=== PACKED out/people/spider.bin ===')
}else{
  doc=await io.read('out/scans/spiderman/spiderman-animations.gltf')
  console.log('=== RAW out/scans/spiderman/spiderman-animations.gltf ===')
}
const root=doc.getRoot()
const byName=new Map(root.listNodes().map(n=>[n.getName(),n]))
const sceneNodes=new Set()
for(const s of root.listScenes())for(const n of s.listChildren())sceneNodes.add(n)

// Skin joints: the skin the exporter attached (root.listSkins, as spider.mjs reads it).
const skin=root.listSkins()[0]
const jointNodes=skin.listJoints()
console.log('skin joints:',jointNodes.length)

// Rest world transforms (no animation): the static scene hierarchy.
function restWorld(node,memo=new Map(),chain=[]){
  if(memo.has(node))return memo.get(node)
  if(chain.includes(node))throw Error('cycle at '+node.getName())
  chain.push(node)
  const local=new Matrix4().compose(
    new Vector3(...(node.getTranslation()??[0,0,0])),
    new Quaternion(...(node.getRotation()??[0,0,0,1])),
    new Vector3(...(node.getScale()??[1,1,1])))
  const parent=node.getParentNode()
  const m=parent?restWorld(parent,memo,chain).clone().multiply(local):local
  chain.pop();memo.set(node,m)
  return m
}
import {Matrix4,Quaternion,Vector3} from 'three'
const rest=new Map()
for(const j of jointNodes)rest.set(j,restWorld(j))

// Rest distances parent-child within the skin.
const parentOf=new Map()
for(const j of jointNodes)parentOf.set(j,j.getParentNode())
const restDist=new Map()
for(const j of jointNodes){
  const p=parentOf.get(j)
  if(p&&rest.has(p)){
    const a=new Vector3().setFromMatrixPosition(rest.get(j))
    const b=new Vector3().setFromMatrixPosition(rest.get(p))
    restDist.set(j,a.distanceTo(b))
  }
}

// Per-node animated TRS at time t.
function trackOf(animation,tracks){
  let byNode=tracks.get(animation)
  if(!byNode){
    byNode=new Map()
    tracks.set(animation,byNode)
    for(const channel of animation.listChannels()){
      const node=channel.getTargetNode(),path=channel.getTargetPath()
      if(path!=='translation'&&path!=='rotation'&&path!=='scale')continue
      const sampler=channel.getSampler()
      byNode.set(node,{...(byNode.get(node)??{}),[path]:{
        times:sampler.getInput().getArray(),values:sampler.getOutput().getArray()}})
    }
  }
  return byNode
}
const lerp=(track,t,step)=>{
  const {times,values}=track,n=times.length,step3=step??3
  const at=i=>values.slice(i*step3,i*step3+step3)
  if(t<=times[0])return at(0)
  if(t>=times[n-1])return at(n-1)
  let i=1;while(times[i]<t)i++
  const u=(t-times[i-1])/(times[i]-times[i-1])
  return at(i-1).map((a,k)=>a+(at(i)[k]-a)*u)
}
const slerp=(track,t)=>{
  const {times,values}=track,n=times.length
  const at=i=>values.slice(i*4,i*4+4)
  if(t<=times[0])return at(0)
  if(t>=times[n-1])return at(n-1)
  let i=1;while(times[i]<t)i++
  const u=(t-times[i-1])/(times[i]-times[i-1]),a=at(i-1),b=at(i)
  const dot=a[0]*b[0]+a[1]*b[1]+a[2]*b[2]+a[3]*b[3],sg=dot<0?-1:1
  return [a[0]+(sg*b[0]-a[0])*u,a[1]+(sg*b[1]-a[1])*u,a[2]+(sg*b[2]-a[2])*u,a[3]+(sg*b[3]-a[3])*u]
}

function worldAt(node,t,tracks,memo,depth=0){
  if(memo.has(node))return memo.get(node)
  if(depth>40)throw Error('cycle')
  const tr=tracks.get(node)
  const p=tr?.translation?lerp(tr.translation,t):node.getTranslation()??[0,0,0]
  const q=tr?.rotation?slerp(tr.rotation,t):node.getRotation()??[0,0,0,1]
  const s=tr?.scale?lerp(tr.scale,t,3):node.getScale()??[1,1,1]
  const local=new Matrix4().compose(new Vector3(...p),new Quaternion(...q),new Vector3(...s))
  const parent=node.getParentNode()
  const m=parent?worldAt(parent,t,tracks,memo,depth+1).clone().multiply(local):local
  memo.set(node,m)
  return m
}

// ---- Per-clip report.
const clipNames=process.argv.find(a=>a.startsWith('--clips='))?.slice(8)?.split(',')??['idle','walk','run','land','parkour_land_big','parkour_land_small']
for(const animation of root.listAnimations()){
  const name=animation.getName()
  if(!clipNames.includes(name))continue
  const tracks=new Map()
  const byNode=trackOf(animation,tracks)
  // Channel inventory.
  const inv=new Map()
  for(const channel of animation.listChannels()){
    const n=channel.getTargetNode().getName(),p=channel.getTargetPath()
    inv.set(n,[...(inv.get(n)??[]),p])
  }
  const scaleRange=new Map()
  for(const channel of animation.listChannels()){
    if(channel.getTargetPath()!=='scale')continue
    const v=channel.getSampler().getOutput().getArray()
    for(let i=0;i<v.length;i+=3)for(let k=0;k<3;k++){
      const x=v[i+k]
      const r=scaleRange.get(channel.getTargetNode().getName())??[Infinity,-Infinity]
      r[0]=Math.min(r[0],x);r[1]=Math.max(r[1],x)
      scaleRange.set(channel.getTargetNode().getName(),r)
    }
  }
  const oddScale=[...scaleRange.entries()].filter(([n,[lo,hi]])=>Math.abs(lo-1)>.02||Math.abs(hi-1)>.02)
  const withScale=[...inv.entries()].filter(([,ps])=>ps.includes('scale'))
  const first=animation.listChannels()[0].getSampler().getInput().getArray()
  const t0=first[0],t1=first[first.length-1],N=40
  const stretch=new Map(),jump=new Map()
  let rootDrift=0,pelvisY=[Infinity,-Infinity],worst=null
  const prev=new Map()
  var rootDriftStart=null
  for(let k=0;k<=N;k++){
    const t=t0+(t1-t0)*k/N
    const memo=new Map()
    const worlds=new Map()
    for(const j of jointNodes)worlds.set(j,worldAt(j,t,byNode,memo))
    for(const j of jointNodes){
      const p=parentOf.get(j)
      if(p&&worlds.has(p)&&restDist.get(j)>1e-6){
        const a=new Vector3().setFromMatrixPosition(worlds.get(j))
        const b=new Vector3().setFromMatrixPosition(worlds.get(p))
        const d=a.distanceTo(b),r=restDist.get(j),ratio=d/r
        const cur=stretch.get(j.getName())
        if(!cur||Math.abs(ratio)>Math.abs(cur.ratio))stretch.set(j.getName(),{ratio:d.toFixed(3)+'/'+r.toFixed(3),t:+t.toFixed(3)})
        const wprev=prev.get(j.getName())
        if(wprev){
          const ja=new Vector3().setFromMatrixPosition(worlds.get(j))
          const jumpDist=ja.distanceTo(wprev.p)
          const curJ=jump.get(j.getName())
          if(!curJ||jumpDist>curJ.d)jump.set(j.getName(),{d:+jumpDist.toFixed(4),t:+t.toFixed(3)})
        }
        prev.set(j.getName(),{p:new Vector3().setFromMatrixPosition(worlds.get(j))})
      }
    }
    const bip=byName.get('Bip001')
    if(bip&&worlds.has(bip)){
      const bp=new Vector3().setFromMatrixPosition(worlds.get(bip))
      if(k===0)rootDriftStart=bp.clone()
      if(k===N)rootDrift=bp.distanceTo(rootDriftStart)
    }
    const pel=byName.get('Bip001_Pelvis')
    if(pel){
      const y=new Vector3().setFromMatrixPosition(worldAt(pel,t,byNode,memo)).y
      pelvisY[0]=Math.min(pelvisY[0],y);pelvisY[1]=Math.max(pelvisY[1],y)
    }
  }
  console.log('\n--- clip',name,'---',
    (t1-t0).toFixed(3)+'s',animation.listChannels().length,'channels')
  if(withScale.length)console.log('  SCALE channels on',withScale.length,'nodes; non-1 values:',oddScale.length?oddScale.map(([n,r])=>n+' '+r[0].toFixed(3)+'..'+r[1].toFixed(3)).slice(0,12).join(', '):'none (all 1.0)')
  const bad=[...stretch.entries()].filter(([n,s])=>{
    const [d,r]=s.ratio.split('/').map(Number)
    return d/r>1.06||d/r<0.94})
  console.log('  stretch outliers (>6%):',bad.length?bad.map(([n,s])=>n+' '+s.ratio+'@'+s.t+'s').slice(0,14).join(', '):'none')
  const jumps=[...jump.entries()].filter(([n,j])=>j.d>0.02).sort((a,b)=>b[1].d-a[1].d)
  console.log('  frame jumps >2cm:',jumps.length?jumps.map(([n,j])=>n+' '+j.d+'m@'+j.t+'s').slice(0,10).join(', '):'none')
  console.log('  root (Bip001) drift over loop:',rootDrift?rootDrift.toFixed(4)+'m':'n/a',
    ' pelvis Y range:',pelvisY[0].toFixed(3),'..',pelvisY[1].toFixed(3))
}
