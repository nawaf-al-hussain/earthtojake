// Build the Spider-Man character pack from the supplied game archive files.
//
//   node scripts/spider.mjs
//
// Reads (never committed — see docs/plans/SPIDER-ANIMATION.md §6):
//   out/scans/spiderman/spiderman-animations.gltf
//   out/scans/spiderman/spiderman-animations.bin
//   out/scans/spiderman/spiderman_d.png
// Writes out/people/spider.bin in the person-pack container
// (u32 json length, JSON descriptor, binary block), which vite serves and
// src/load.js person() reads like any other person pack.
//
// Only the clips the animation controller plays are kept; channels on
// non-skinned helper nodes are dropped (the Bip001 root is kept: its
// translation carries the body's own rise and fall). The diffuse texture is
// resized and embedded; the mesh is meshopt-compressed like the scene pack.
import {readFile,writeFile,mkdir,access} from 'node:fs/promises'
import {NodeIO,Logger} from '@gltf-transform/core'
import {ALL_EXTENSIONS} from '@gltf-transform/extensions'
import {dedup,meshopt,prune,resample} from '@gltf-transform/functions'
import {joinPrimitives} from '@gltf-transform/functions'
import {MeshoptEncoder,MeshoptDecoder} from 'meshoptimizer'
import sharp from 'sharp'

// The controller's clip table (src/player/spider/clips.js names).
const CLIPS = ['idle','walk','run','run_stop','crouch_basic','jump_from_idle',
  'jump_from_idle_start','jump_from_run','jump_from_run_start','jump_from_idle_high',
  'parkour_land_small','parkour_land_big','jump_over_obstacle1','idle_to_wall_idle',
  'wall_idle','wall_run','wall_move_to_ground','swing_start_basic','swing_basic_idle',
  'swing_basic_headdown','swing_dive','swing_quit','grapple_to_run']

const SOURCE = 'out/scans/spiderman/spiderman-animations.gltf'

await Promise.all([MeshoptEncoder.ready,MeshoptDecoder.ready])
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder})

async function exists(path){try{await access(path);return true}catch{return false}}

function split(bytes){
  const end=20+bytes.readUInt32LE(12)
  const descriptor=JSON.parse(bytes.subarray(20,end))
  if(bytes.toString('ascii',end+4,end+7)!=='BIN'||
    bytes.readUInt32LE(end)+end+8!==bytes.length||
    [...descriptor.buffers,...descriptor.images].some(x=>x.uri))throw Error('Invalid scene block')
  return {descriptor,bytes:bytes.subarray(end+8)}
}

async function pack(){
  if(!await exists(SOURCE))throw Error('Missing '+SOURCE+' — put the archive files there (see docs/plans/SPIDER-ANIMATION.md).')
  const doc=await io.read(SOURCE)
  const root=doc.getRoot()

  // Rig facts, verified against the study in docs/plans/SPIDER-ANIMATION.md §2.
  const skins=root.listSkins()
  if(root.listMeshes().length!==1||skins.length!==1||root.listMaterials().length!==1)
    throw Error('Unexpected spider rig: meshes/skins/materials')
  const joints=skins[0].listJoints()
  const names=new Set(joints.map(j=>j.getName()))
  if(!names.has('Bip001_Pelvis'))throw Error('Unexpected spider skeleton: no Bip001_Pelvis')

  // The exporter ships the mesh as two primitives (the body and the eye
  // lenses) over shared vertices; the game wants one figure, as the scan is.
  // The primitives join into one, so every page that draws this mesh — the
  // player and the crowd's copies of it — draws the whole figure at once.
  const spiderMesh=root.listMeshes()[0]
  const primitives=spiderMesh.listPrimitives()
  if(primitives.length>1){
    const joined=joinPrimitives(primitives)
    for(const prim of primitives)spiderMesh.removePrimitive(prim)
    spiderMesh.addPrimitive(joined)
  }
  if(spiderMesh.listPrimitives().length!==1)
    throw Error('Unexpected spider mesh after join')
  // One diffuse texture, resized and embedded; no other maps are referenced.
  const material=root.listMaterials()[0]
  const color=material.getBaseColorTexture()
  if(!color)throw Error('Unexpected spider material: no base color texture')
  const jpeg=await sharp(color.getImage()).resize(1024,1024)
    .jpeg({quality:92,mozjpeg:true,chromaSubsampling:'4:4:4'}).toBuffer()
  color.setImage(jpeg).setMimeType('image/jpeg')

  // Keep only the clips the controller plays; every other animation goes.
  const kept=[]
  for(const animation of root.listAnimations()){
    if(CLIPS.includes(animation.getName()))kept.push(animation)
    else animation.dispose()
  }
  const missing=CLIPS.filter(name=>!kept.some(a=>a.getName()===name))
  if(missing.length)throw Error('Missing clips: '+missing.join(', '))

  // Drop channels on nodes that are neither skin joints nor the Bip001 root:
  // they are exporter helpers (Footsteps, Forearm, camera/enemy points) whose
  // transforms no skinned vertex follows.
  const jointsAndRoot=new Set([...joints])
  for(const node of root.listNodes())if(node.getName()==='Bip001')jointsAndRoot.add(node)
  let dropped=0
  for(const animation of kept)
    for(const channel of animation.listChannels())
      if(!jointsAndRoot.has(channel.getTargetNode())){channel.dispose();dropped++}
  if(dropped===0)throw Error('No helper channels found: unexpected channel layout')

  // Root-motion guard: the character must stay put. Bip001's translation
  // carries the body's own motion — the rise and fall of a crouch, the
  // forward lean of a run, the lunge of a takeoff — all kept, because they
  // are the pose and the motor's motion dominates them. What is frozen,
  // whole, at the clip's first sample, is the net drift a clip was baked
  // with: swing_quit's metre of release drop and its like, which would
  // double-apply under the motor's authority. The crossfade lands on the
  // pose the clip started from either way.
  const frozen=[]
  for(const animation of kept){
    for(const channel of animation.listChannels()){
      const node=channel.getTargetNode()
      if(node.getName()!=='Bip001'||channel.getTargetPath()!=='translation')continue
      const output=channel.getSampler().getOutput()
      const samples=output.getArray()
      const first=[samples[0],samples[1],samples[2]]
      const last=samples.slice(samples.length-3)
      const net=Math.hypot(last[0]-first[0],last[1]-first[1],last[2]-first[2])
      if(net>35){
        for(let i=0;i<samples.length;i+=3){samples[i]=first[0];samples[i+1]=first[1];samples[i+2]=first[2]}
        frozen.push(animation.getName())
      }
    }
  }
  if(frozen.length)console.log('Root drift frozen at first sample:',frozen.join(', '))

  // ---- The crowd's recorded stances and the figure's colours: emitted as
  // source modules (src/player/spider/stances.js, pigment.js), committed
  // like crowd/poses.js is, rebuilt whenever the pack is.
  await emitModules(doc)

  const {descriptor,bytes}=split(Buffer.from(await (async()=>{
    doc.setLogger(new Logger(Logger.Verbosity.ERROR))
    // SPIDER_TRANSFORM=none skips packing transforms (a bisect aid for the
    // attribute pipeline); the default matches the scene pack's.
    const mode=process.env.SPIDER_TRANSFORM??'full'
    if(mode==='none')return io.writeBinary(doc)
    const steps=[prune(),...(mode==='nodup'?[]:[dedup()]),resample(),
      meshopt({encoder:MeshoptEncoder,level:'high',quantizePosition:16,quantizeNormal:12,quantizeTexcoord:15})]
    await doc.transform(...steps)
    return io.writeBinary(doc)
  })()))
  if(descriptor.meshes.length!==1||descriptor.skins?.length!==1||
    descriptor.images.length!==1||!descriptor.extensionsRequired.includes('EXT_meshopt_compression')||
    !descriptor.animations.some(a=>a.name==='idle'))throw Error('Unexpected spider pack')
  const index=Buffer.from(JSON.stringify({paintings:[],descriptor}))
  const header=Buffer.alloc(4)
  header.writeUInt32LE(index.length)
  const pack=Buffer.concat([header,index,bytes])
  await mkdir('out/people',{recursive:true})
  await writeFile('out/people/spider.bin',pack)

  // Report: what shipped, and how the clip set behaves.
  const list=descriptor.animations.map(a=>{
    const input=a.samplers[a.channels[0].sampler].input
    const acc=descriptor.accessors[input]
    return {name:a.name,channels:a.channels.length,
      seconds:+(acc.max[0]-(acc.min[0]||0)).toFixed(3)}
  }).sort((a,b)=>a.name<b.name?-1:1)
  const jointsInPack=descriptor.skins[0].joints.length
  console.log('Spider pack',Math.round(pack.length/1024)+' KiB,',
    jointsInPack,'joints,',list.length,'clips,',dropped,'helper channels dropped')
  for(const a of list)console.log(' ',a.name.padEnd(24),a.seconds+'s',a.channels+'ch')
}

// ---- The crowd's recorded stances (docs/plans/SPIDER-ANIMATION.md §4).
//
// Light figures are posed from recorded frames (crowd/retarget.js): a few
// joints' positions a frame, in the figure's own frame (+Y up, facing +Z),
// millimetres, in the exact clip layout the crowd's picker reads
// (crowd/poses.js). Spider-Man's frames are sampled from his own clips
// here, so his distant crowd is drawn by the same instanced figures every
// other person has, at the same cost — including on phones, where no full
// character is built at all.
import {Matrix4,Quaternion,Vector3} from 'three'

// The recorded names (crowd/poses.js) and the spider joints that answer
// them; head_end has no bone of its own and is carried past the head below.
const STANCE_JOINTS=[
  ['hip','Bip001_Pelvis'],['spine_02','Bip001_Spine1'],['spine_03','Bip001_Spine2'],
  ['neck','Bip001_Neck'],['head','Bip001_Head'],['head_end',null],
  ['upperarm_l','Bip001_L_UpperArm'],['lowerarm_l','Bip001_L_Forearm'],
  ['hand_l','Bip001_L_Hand'],['middle_01_l','Bip001_L_Finger2'],
  ['upperarm_r','Bip001_R_UpperArm'],['lowerarm_r','Bip001_R_Forearm'],
  ['hand_r','Bip001_R_Hand'],['middle_01_r','Bip001_R_Finger2'],
  ['upperleg_l','Bip001_L_Thigh'],['lowerleg_l','Bip001_L_Calf'],
  ['foot_l','Bip001_L_Foot'],['ball_l','Bip001_L_Toe0'],
  ['upperleg_r','Bip001_R_Thigh'],['lowerleg_r','Bip001_R_Calf'],
  ['foot_r','Bip001_R_Foot'],['ball_r','Bip001_R_Toe0'],
]
// The clips the crowd's picker reads, and where each one's frames come
// from: [clip, source clip, frames, stride metres a loop or keys]. The
// strides carry the controller's native paces (spider/clips.js); the keys
// spread the pose evenly where the source clip has no key of its own.
const STANCE_CLIPS=[
  ['idle','idle',4,null],
  ['walk','walk',10,2.134],
  ['run','run',12,4.08],
  ['swing','swing_basic_idle',9,[-1.2,-.9,-.6,-.3,0,.3,.6,.9,1.2]],
  ['air','jump_from_idle_high',6,[-20,-8,0,10,25,45]],
  ['dive','swing_dive',3,[10,40,70]],
  ['wall','wall_idle',8,null,'upright'],
  ['land','parkour_land_small',1,[0]],
  ['swim','idle',6,null],
]

// Per-node animation tracks, read once per animation.
function trackOf(animation,tracks){
  let byNode=tracks.get(animation)
  if(!byNode){
    byNode=new Map()
    tracks.set(animation,byNode)
    for(const channel of animation.listChannels()){
      const node=channel.getTargetNode(),path=channel.getTargetPath()
      if(path!=='translation'&&path!=='rotation')continue
      const sampler=channel.getSampler()
      byNode.set(node,{...(byNode.get(node)??{}),[path]:{
        times:sampler.getInput().getArray(),values:sampler.getOutput().getArray()}})
    }
  }
  return byNode
}

const lerp3=(track,t)=>{
  const {times,values}=track,n=times.length
  if(t<=times[0])return values.slice(0,3)
  if(t>=times[n-1])return values.slice((n-1)*3,(n-1)*3+3)
  let i=1;while(times[i]<t)i++
  const u=(t-times[i-1])/(times[i]-times[i-1]),a=(i-1)*3,b=i*3
  return [values[a]+(values[b]-values[a])*u,
    values[a+1]+(values[b+1]-values[a+1])*u,values[a+2]+(values[b+2]-values[a+2])*u]
}
const slerp4=(track,t)=>{
  const {times,values}=track,n=times.length
  const at=i=>values.slice(i*4,i*4+4)
  if(t<=times[0])return at(0)
  if(t>=times[n-1])return at(n-1)
  let i=1;while(times[i]<t)i++
  const u=(t-times[i-1])/(times[i]-times[i-1]),a=at(i-1),b=at(i)
  const dot=a[0]*b[0]+a[1]*b[1]+a[2]*b[2]+a[3]*b[3],s=dot<0?-1:1
  return [a[0]+(s*b[0]-a[0])*u,a[1]+(s*b[1]-a[1])*u,a[2]+(s*b[2]-a[2])*u,a[3]+(s*b[3]-a[3])*u]
}

function recordStances(doc){
  const root=doc.getRoot()
  const byName=new Map(root.listNodes().map(n=>[n.getName(),n]))
  const animations=new Map(root.listAnimations().map(a=>[a.getName(),a]))
  const missing=STANCE_CLIPS.filter(([,s])=>!animations.get(s)).map(([,s])=>s)
  if(missing.length)throw Error('Missing stance source clips: '+missing.join(', '))
  const trackSets=new Map()
  const tracksOf=name=>trackOf(animations.get(name),trackSets)
  // The world position of one node at time t of the clip's tracks: rest
  // TRS under the animated ancestors, composed from the scene root.
  const world=(node,t,memo,depth=0)=>{
    const hit=memo.get(node)
    if(hit)return hit
    if(depth>32)throw Error('node cycle')
    const track=trackCache.get(node)??{}
    const tr=track.translation,ro=track.rotation
    const p=tr?lerp3(tr,t):(node.getTranslation()??[0,0,0])
    const q=ro?slerp4(ro,t):(node.getRotation()??[0,0,0,1])
    const s=node.getScale()??[1,1,1]
    const local=new Matrix4().compose(new Vector3(...p),new Quaternion(...q),new Vector3(...s))
    const parent=node.getParentNode()
    const m=parent?world(parent,t,memo,depth+1).clone().multiply(local):local
    memo.set(node,m)
    return m
  }
  // Some source clips were captured with the character pitched onto a wall
  // (the wall crawl lies ~87° from vertical, measured with
  // scripts/spider_root_orientation.mjs). The game's motor keeps the root
  // upright, and the figure's frame has no wall to lie against, so a marked
  // clip's frames are rotated back upright about the character's origin,
  // leaving a crouched, wall-ready pose.
  const chain=[]
  {
    let n=byName.get('Bip001'),seen=new Set()
    while(n&&!seen.has(n)){seen.add(n);chain.unshift(n);n=n.getParentNode()}
  }
  const uprighted=[]
  let trackCache=new Map()
  const frames=[],clips={}
  for(const [name,source,count,extra,flags] of STANCE_CLIPS){
    trackCache=tracksOf(source)
    const animation=animations.get(source)
    const input=animation.listChannels()[0].getSampler().getInput().getArray()
    const start=input[0],duration=(input[input.length-1]-start)||1
    const upright=flags==='upright'
    clips[name]={at:frames.length,n:count,...(typeof extra==='number'?{stride:extra}:{keys:extra})}
    for(let k=0;k<count;k++){
      const t=start+(count===1?duration/2:k/count*duration)
      const memo=new Map(),J=STANCE_JOINTS.length,frame=new Float32Array(J*3)
      const spots={}
      for(const [joint,bone] of STANCE_JOINTS){
        if(!bone){spots[joint]=null;continue}
        const node=byName.get(bone)
        if(!node)throw Error('Missing stance joint bone: '+bone)
        spots[joint]=new Vector3().setFromMatrixPosition(world(node,t,memo)).multiplyScalar(1000)
      }
      if(upright){
        // The body's up, as the clip holds it: the root chain's world
        // rotation applied to the biped's up axis, at this frame.
        const worldQ=new Quaternion()
        for(const node of chain){
          const ro=trackCache.get(node)?.rotation
          worldQ.multiply(new Quaternion(...(ro?slerp4(ro,t):(node.getRotation()??[0,0,0,1]))))
        }
        const up=new Vector3(0,0,1).applyQuaternion(worldQ)
        if(up.y<.5){
          const fix=new Quaternion().setFromUnitVectors(up,new Vector3(0,1,0))
          for(const key of Object.keys(spots))if(spots[key])spots[key].applyQuaternion(fix)
          // The turn was about the origin, so the feet — pointed along the
          // wall before — may sit under it now. Re-anchor the lowest foot
          // on the ground line.
          const low=Math.min(spots.foot_l.y,spots.foot_r.y,spots.ball_l.y,spots.ball_r.y)
          for(const key of Object.keys(spots))if(spots[key])spots[key].y-=low
          if(!uprighted.includes(name))uprighted.push(name)
        }
      }
      // The head's end, where the rig has no bone for it: the neck-to-head
      // line carried past the head, so the head still turns whole.
      const head=spots.head,neck=spots.neck
      spots.head_end=head.clone().addScaledVector(head.clone().sub(neck),.2)
      for(let j=0;j<J;j++){
        const p=spots[STANCE_JOINTS[j][0]]
        frame[j*3]=Math.max(-32767,Math.min(32767,Math.round(p.x)))
        frame[j*3+1]=Math.max(-32767,Math.min(32767,Math.round(p.y)))
        frame[j*3+2]=Math.max(-32767,Math.min(32767,Math.round(p.z)))
      }
      frames.push(frame)
    }
  }
  if(uprighted.length)console.log('Stance frames uprighted:',uprighted.join(', '))
  const ints=new Int16Array(frames.length*STANCE_JOINTS.length*3)
  frames.forEach((f,i)=>ints.set(f,i*f.length))
  return {names:STANCE_JOINTS.map(([n])=>n),clips,
    data:Buffer.from(ints.buffer).toString('base64'),frames:frames.length}
}

// ---- The figure's colours: the suit's own map, sampled at each vertex.
async function samplePigment(doc){
  const prim=doc.getRoot().listMeshes()[0].listPrimitives()[0]
  const uv=prim.getAttribute('TEXCOORD_0')
  const color=doc.getRoot().listMaterials()[0].getBaseColorTexture()
  const {data,info}=await sharp(color.getImage()).raw().toBuffer({resolveWithObject:true})
  const channels=info.channels,count=uv.getCount(),out=new Float32Array(count*4)
  for(let i=0;i<count;i++){
    const e=uv.getElement(i,[0,0])
    const u=Math.min(info.width-1,Math.max(0,Math.round(e[0]*(info.width-1))))
    const v=Math.min(info.height-1,Math.max(0,Math.round(e[1]*(info.height-1))))
    const o=(v*info.width+u)*channels
    out[i*4]=data[o]/255;out[i*4+1]=data[o+1]/255;out[i*4+2]=data[o+2]/255;out[i*4+3]=1
  }
  return out
}

const GENERATOR_NOTE=`// Generated by scripts/spider.mjs from the owner's Spider-Man archive
// (out/scans/spiderman/, never committed). Do not edit by hand: rebuild with
// node scripts/spider.mjs. See docs/plans/SPIDER-ANIMATION.md.`

async function emitModules(doc){
  const stances=recordStances(doc)
  await writeFile('src/player/spider/stances.js',
    `${GENERATOR_NOTE}\n// The crowd's light-figure frames: the same names, clip layout and units\n// as crowd/poses.js, sampled from Spider-Man's own clips, so the crowd's\n// picker and retargeting read him like any other person.\nexport const stances=${JSON.stringify(stances)}\n`)
  const pigment=await samplePigment(doc)
  const bytes=new Uint8Array(pigment.length)
  for(let i=0;i<pigment.length;i++)bytes[i]=Math.max(0,Math.min(255,Math.round(pigment[i]*255)))
  await writeFile('src/player/spider/pigment.js',
    `${GENERATOR_NOTE}\n// One vertex of the suit's colour each, sampled from the diffuse map at\n// the vertex's UV: the light figures' colours (one suit, one row).\nexport const suitPigment='${Buffer.from(bytes.buffer).toString('base64')}'\n`)
  console.log('stances',stances.frames,'frames; pigment',pigment.length/4,'vertices')
}


await pack()
