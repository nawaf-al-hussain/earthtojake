// Fix the SpiderFuser GLB's inverse bind matrices SAFELY, using three.js
// math (Matrix4/Quaternion) — the hand-rolled cofactor invert was row-major
// and wrong for glTF's column-major arrays. For each joint,
// IBM := inverse(world matrix of the joint at rest). Verifies before and
// after; writes to a temp file first. glTF accessors' byteOffset defaults
// to 0 when absent — an earlier run missed that and wrote at offset NaN,
// which Node's Buffer.copy landed at the file head (the corruption that
// took the two deployed GLBs down; they were restored from the live site).
import * as T from 'three'
import {readFileSync,writeFileSync,copyFileSync} from 'node:fs'

function parseGlb(file){
  const b=readFileSync(file)
  const jlen=b.readUInt32LE(12)
  const json=JSON.parse(b.slice(20,20+jlen).toString())
  const binAt=12+8+((jlen+3)&~3)
  const binLen=b.readUInt32LE(binAt)
  return {b,json,binOff:binAt+8,binLen}
}
function nodeMatrix(node){
  const m=new T.Matrix4()
  if(node.matrix){m.fromArray(node.matrix);return m}
  const q=new T.Quaternion(...(node.rotation||[0,0,0,1]))
  m.compose(new T.Vector3(...(node.translation||[0,0,0])),q,
    new T.Vector3(...(node.scale||[1,1,1])))
  return m
}
function readMat(b,off){
  const m=new T.Matrix4()
  m.fromArray(Array.from({length:16},(_,i)=>b.readFloatLE(off+i*4)))
  return m
}
function writeMat(b,off,m){
  m.elements.forEach((v,i)=>b.writeFloatLE(v,off+i*4))
}

for(const file of process.argv.slice(2)){
  const {b,json,binOff,binLen}=parseGlb(file)
  const nodes=json.nodes
  const parent={}
  for(const ni of json.scenes[json.scene||0].nodes) parent[ni]=-1
  for(let i=0;i<nodes.length;i++)for(const c of (nodes[i].children||[])) parent[c]=i
  const world=new Array(nodes.length).fill(null)
  function w(i){
    if(world[i])return world[i]
    const p=parent[i]
    const m=nodeMatrix(nodes[i])
    world[i]=(p!==undefined&&p!==-1)?w(p).clone().multiply(m):m
    return world[i]
  }
  // cross-check my tree math against a three-built hierarchy (same JSON)
  {
    const objs=nodes.map(n=>{
      const o=new T.Bone();o.name=n.name||''
      if(n.matrix)o.applyMatrix4(new T.Matrix4().fromArray(n.matrix))
      else{
        if(n.translation)o.position.fromArray(n.translation)
        if(n.rotation)o.quaternion.fromArray(n.rotation)
        if(n.scale)o.scale.fromArray(n.scale)
      }
      return o
    })
    nodes.forEach((n,i)=>n.children?.forEach(c=>objs[i].add(objs[c])))
    const root=new T.Group()
    json.scenes[json.scene||0].nodes.forEach(i=>root.add(objs[i]))
    root.updateMatrixWorld(true)
    let worst=0
    nodes.forEach((n,i)=>{
      if(!world[i])return
      const tw=objs[i].matrixWorld.elements
      const mw=world[i].elements
      for(let k=0;k<16;k++)worst=Math.max(worst,Math.abs(tw[k]-mw[k]))
    })
    if(worst>1e-4)throw Error('world matrices disagree with three: '+worst)
    console.log('  world check vs three: max delta',worst.toExponential(1))
  }
  let patched=0
  for(const skin of (json.skins||[])){
    const acc=json.accessors[skin.inverseBindMatrices]
    const bv=json.bufferViews[acc.bufferView]
    const base=binOff+(bv.byteOffset||0)+(acc.byteOffset||0)
    const bytes=acc.count*64
    if(base+bytes>binOff+binLen)throw Error('IBM region outside bin: '+base+'+'+bytes)
    const cur=readMat(b,base)
    for(const v of cur.elements)if(!Number.isFinite(v))throw Error('current IBM[0] not finite; refusing to patch blind')
    for(let j=0;j<acc.count;j++){
      const worldj=w(skin.joints[j])
      const inv=worldj.clone().invert()
      // verify: inv * world == identity
      const id=inv.clone().multiply(worldj)
      const e=id.elements
      const err=Math.hypot(e[0]-1,e[5]-1,e[10]-1,e[12],e[13],e[14],e[1],e[2],e[4],e[6],e[8],e[9])
      if(err>1e-3)throw Error('joint '+j+' verify err '+err)
      writeMat(b,base+j*64,inv)
      patched++
    }
  }
  const tmp=file+'.fixed'
  // The mesh node rides the identity root while the raw vertices are in the
  // rig's 0.1-authored units: the exporter lost the ×10 the AdvancedSuit
  // branch carries (mesh extent 0.184 vs a 1.84 m skeleton). Restore it.
  // The mesh node's transform cancels out of three's skinned rendering
  // (measured: node scale 10 and 100 render identically), so the size has
  // to live in the vertices: the suit's POSITION data is authored 10x small
  // (0.184 extent vs a 1.84 m skeleton — the AdvancedSuit branch's x10 was
  // meant for it and never reached the mesh). Bake it into the vertices and
  // keep the mesh node transform-free: every loader then reads 1.84 m.
  const meshNodeIdx=json.nodes.findIndex(n=>n.mesh!==undefined)
  if(meshNodeIdx>=0&&json.nodes[meshNodeIdx].scale){
    delete json.nodes[meshNodeIdx].scale
  }
  {
    const mesh=json.meshes[json.nodes[meshNodeIdx].mesh]
    for(const prim of mesh.primitives){
      const pAcc=json.accessors[prim.attributes.POSITION]
      const pView=json.bufferViews[pAcc.bufferView]
      const base=binOff+(pView.byteOffset||0)+(pAcc.byteOffset||0)
      for(let i=0;i<pAcc.count*3;i++)b.writeFloatLE(b.readFloatLE(base+i*4)*10,base+i*4)
      pAcc.min=pAcc.min.map(v=>v*10);pAcc.max=pAcc.max.map(v=>v*10)
    }
    console.log('  POSITION baked x10:',mesh.primitives.length,'primitive(s)')
  }
  const jsonBytes=Buffer.from(JSON.stringify(json),'utf8')
  const jsonPad=(4-(jsonBytes.length%4))%4
  const binData=b.subarray(binOff,binOff+binLen)
  const total=12+8+jsonBytes.length+jsonPad+8+binData.length
  const out=Buffer.alloc(total)
  out.write('glTF',0,'latin1');out.writeUInt32LE(2,4);out.writeUInt32LE(total,8)
  out.writeUInt32LE(jsonBytes.length+jsonPad,12);out.write('JSON',16,'latin1')
  jsonBytes.copy(out,20)
  for(let i=0;i<jsonPad;i++)out[20+jsonBytes.length+i]=0x20
  const binAt2=20+jsonBytes.length+jsonPad
  out.writeUInt32LE(binData.length,binAt2);out.write('BIN\0',binAt2+4,'latin1')
  binData.copy(out,binAt2+8)
  writeFileSync(tmp,out)
  // re-parse the temp: JSON intact, one bind round-trips
  const {b:b2,json:j2,binOff:bo}=parseGlb(tmp)
  const acc=j2.skins[0]&&j2.accessors[j2.skins[0].inverseBindMatrices]
  if(!acc||!j2.meshes?.length)throw Error('temp parse lost structure')
  const bv=j2.bufferViews[acc.bufferView]
  const base=bo+(bv.byteOffset||0)+(acc.byteOffset||0)
  const id=readMat(b2,base).multiply(w(j2.skins[0].joints[0]))
  const e=id.elements
  const err=Math.hypot(e[0]-1,e[5]-1,e[10]-1,e[12],e[13],e[14])
  if(err>1e-3)throw Error('temp verification failed: '+err)
  copyFileSync(tmp,file)
  console.log(file,'->',patched,'binds rewritten, round-trip err',err.toExponential(1),'(bin',binLen,'bytes intact)')
}
