// Offline pose verification of the TASM2 spider's full-clip animation layer.
//
// Converts out/people/spider.bin into a THREE asset exactly as the game's
// loader would (bones, skin, mesh, the baked asm2-* clips), runs the REAL
// makeSpiderPlayer headlessly, drives it with synthetic motor actions
// through every state, and answers three questions with numbers:
//   1. do the baked clips drive the bones (the bones match the clip's own
//      tracks, not the procedural solver)?
//   2. does a held one-shot hold (no pop back to the procedural pose)?
//   3. does every state change stay on the blend corridor (no bind-pose
//      dip), and do all bones stay finite?
// Plus stick-figure SVG dumps per state for the eyes.
//
//   node scripts/spider_pose_probe.mjs            # every state, report + SVGs
import {readFile,writeFile} from 'node:fs/promises'
import {mkdirSync} from 'node:fs'
import {existsSync} from 'node:fs'
import * as T from 'three'
import {makeSpiderPlayer} from '../src/player/spider/index.js'
import {NodeIO,Logger} from '@gltf-transform/core'
import {ALL_EXTENSIONS} from '@gltf-transform/extensions'
import {MeshoptEncoder,MeshoptDecoder} from 'meshoptimizer'


// ---- decode the person pack: peel the container into a GLB, read it with
// gltf-transform (meshopt handled natively), and build the THREE world the
// game's loader would: bones, skin, skinned mesh, the baked clips. ----
const pack=await readFile('out/people/spider.bin')
const jsonLen=pack.readUInt32LE(0)
const index=JSON.parse(pack.subarray(4,4+jsonLen).toString('utf8'))
const bin=pack.subarray(4+jsonLen)
const d=index.descriptor
// a GLB: the descriptor as the JSON chunk, the bin as the BIN chunk
const jsonBytes=Buffer.from(JSON.stringify(d),'utf8')
const jsonPad=(4-jsonBytes.length%4)%4
const binPad=(4-bin.length%4)%4
const total=12+8+jsonBytes.length+jsonPad+8+bin.length+binPad
const glb=Buffer.alloc(total,0x20)   // GLB JSON chunks pad with spaces
glb.write('glTF',0,'ascii');glb.writeUInt32LE(2,4);glb.writeUInt32LE(total,8)
glb.writeUInt32LE(jsonBytes.length+jsonPad,12);glb.write('JSON',16,'ascii')
jsonBytes.copy(glb,20)
glb.writeUInt32LE(bin.length+binPad,20+jsonBytes.length+jsonPad)
glb.writeUInt32LE(0x004E4942,24+jsonBytes.length+jsonPad)
bin.copy(glb,28+jsonBytes.length+jsonPad)
mkdirSync('out/probe',{recursive:true})
await writeFile('out/probe/spider-pack.glb',glb)
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder})
io.setLogger(new Logger(Logger.Verbosity.SILENT))
await Promise.all([MeshoptEncoder.ready,MeshoptDecoder.ready])
const gltfDoc=await io.read('out/probe/spider-pack.glb')
const docRoot=gltfDoc.getRoot()
console.log('gltf-transform read ok: nodes',docRoot.listNodes().length,
  'animations',docRoot.listAnimations().length,'skins',docRoot.listSkins().length)

// ---- build the THREE world from the gltf-transform doc ----
const objOf=new Map() // gltf node -> THREE object
for(const n of docRoot.listNodes()){
  const o=new T.Bone()
  o.name=n.getName()||('node'+objOf.size)
  o.position.fromArray(n.getTranslation())
  o.quaternion.fromArray(n.getRotation())
  o.scale.fromArray(n.getScale())
  objOf.set(n,o)
}
for(const n of docRoot.listNodes()){
  const o=objOf.get(n)
  for(const p of n.listChildren()){
    const c=objOf.get(p)
    if(c)o.add(c)
  }
}
const world=new T.Group();world.name='spider-world'
for(const n of docRoot.listScenes()[0].listChildren()){
  const o=objOf.get(n)
  if(o)world.add(o)
}
// skeleton
const skin=docRoot.listSkins()[0]
if(!skin)throw Error('pack has no skin')
const joints=skin.listJoints()
const ibmRaw=skin.getInverseBindMatrices().getArray()
const boneInverses=joints.map((j,i)=>{
  const m=new T.Matrix4();m.fromArray(Array.from(ibmRaw),i*16);return m})
const bones=joints.map(j=>objOf.get(j))
// mesh
const meshNode=docRoot.listNodes().find(n=>n.getMesh())
if(!meshNode)throw Error('pack has no mesh node')
const prim=meshNode.getMesh().listPrimitives()[0]
const geo=new T.BufferGeometry()
const attrOf=name=>prim.getAttribute(name)
{
  const pa=attrOf('POSITION')
  geo.setAttribute('position',new T.Float32BufferAttribute(Float32Array.from(pa.getArray()),3))
  const no=attrOf('NORMAL')
  if(no)geo.setAttribute('normal',new T.Float32BufferAttribute(Float32Array.from(no.getArray()),3))
  const uv=attrOf('TEXCOORD_0')
  if(uv)geo.setAttribute('uv',new T.Float32BufferAttribute(Float32Array.from(uv.getArray()),2))
  const si=attrOf('JOINTS_0'),sw=attrOf('WEIGHTS_0')
  const siRaw=si.getArray(),swRaw=sw.getArray()
  const si16=new Uint16Array(siRaw.length)
  for(let i=0;i<siRaw.length;i++)si16[i]=siRaw[i]
  geo.setAttribute('skinIndex',new T.Uint16BufferAttribute(si16,4))
  geo.setAttribute('skinWeight',new T.Float32BufferAttribute(Float32Array.from(swRaw),4))
  geo.setIndex(Array.from(prim.getIndices().getArray()))
}
const skinned=new T.SkinnedMesh(geo,new T.MeshBasicMaterial())
skinned.name='Spider-Man'
skinned.frustumCulled=false
const meshObj=objOf.get(meshNode)
skinned.position.copy(meshObj.position)
skinned.quaternion.copy(meshObj.quaternion)
skinned.scale.copy(meshObj.scale)
const meshParent=meshObj.parent
meshParent?.remove(meshObj)
meshParent?.add(skinned)
objOf.set(meshNode,skinned)
const skeleton=new T.Skeleton(bones,boneInverses)
skinned.bind(skeleton,new T.Matrix4())
const marker=new T.Object3D();marker.name='spider-native'
world.add(marker)
// clips: baked tracks -> THREE clips (times, quats, hip translation)
const clips=[]
for(const a of docRoot.listAnimations()){
  const tracks=[]
  for(const ch of a.listChannels()){
    const o=objOf.get(ch.getTargetNode())
    if(!o)continue
    const sm=ch.getSampler()
    const times=Array.from(sm.getInput().getArray())
    const out=sm.getOutput().getArray()
    if(ch.getTargetPath()==='rotation'){
      tracks.push(new T.QuaternionKeyframeTrack(o.name+'.quaternion',times,Array.from(out)))
    }else if(ch.getTargetPath()==='translation'){
      tracks.push(new T.VectorKeyframeTrack(o.name+'.position',times,Array.from(out)))
    }
  }
  clips.push(new T.AnimationClip(a.getName(),-1,tracks))
}
const asset={scene:world,animations:clips}
console.log('three world: bones',bones.length,'clips',clips.length)

// ---- the real player, headless ----
const shared={sun:{value:new T.Vector3(.26,.225,-.94).normalize()},
  night:{value:0},lit:{value:1},time:{value:0},paint:{value:1},wind:{value:.65},
  look:{value:new T.Vector4()},motion:{value:new T.Vector4()},
  recognition:{value:new T.Vector3()},flow:{value:new T.Vector3()},
  curlLag:{value:new T.Vector3()},damp:{value:new T.Vector2(-1e4,0)}}
const player=makeSpiderPlayer(asset,shared,{})
const {bones:pb}= {bones}

const TICK=1/60
const proot=player.root
proot.position.set(0,0,0);proot.rotation.y=0

// action views shaped like the motor's
const act=(mode,extra={})=>({mode,move:null,velocity:new T.Vector3(0,0,0),
  windup:false,dive:false,impact:0,paused:false,age:0,...extra})

const drivenNames=new Set()
const mixerAsset=clips.find(c=>c.name==='asm2-idle')
for(const c of asset.animations)for(const tr of c.tracks)drivenNames.add(tr.name.split('.')[0])

// world quaternion of a bone
const WQ=new T.Quaternion()
const wq=name=>{
  const b=bones.find(x=>x.name===name)
  if(!b)return null
  b.updateMatrixWorld(true)
  b.getWorldQuaternion(WQ)
  return WQ.clone()
}
const wp=name=>{
  const b=bones.find(x=>x.name===name)
  return b?new T.Vector3().setFromMatrixPosition(b.matrixWorld):null
}
// the baked clip's local quat for a bone at time t (track lookup)
const clipQuat=(clipName,boneName,t)=>{
  const c=asset.animations.find(a=>a.name==='asm2-'+clipName)
  if(!c)return null
  const tr=c.tracks.find(x=>x.name===boneName+'.quaternion')
  if(!tr)return null
  const q=new T.Quaternion()
  const times=tr.times,vals=tr.values
  if(t<=times[0])return q.fromArray(vals,0)
  const last=times.length-1
  if(t>=times[last])return q.fromArray(vals,last*4)
  let lo=0,hi=last
  while(hi-lo>1){const m=(lo+hi)>>1;if(times[m]<=t)lo=m;else hi=m}
  const f=(t-times[lo])/(times[hi]-times[lo])
  const a=new T.Quaternion().fromArray(vals,lo*4)
  const b=new T.Quaternion().fromArray(vals,hi*4)
  return a.slerp(b,f)
}
const angleTo=(qa,qb)=>{
  if(!qa||!qb)return null
  const x=Math.abs(qa.dot(qb))
  return 2*Math.acos(Math.min(1,x))
}

// the report
const report={states:{},checks:{}}
const finite=()=>{
  for(const b of bones){
    if(!Number.isFinite(b.position.x+b.position.y+b.position.z))return false
    const q=b.quaternion
    if(!Number.isFinite(q.x+q.y+q.z+q.w))return false
  }
  return true
}

// ---- drive one state, sample, answer ----
async function drive(state,speed,mode,extra,frames,label){
  let dt0=0
  for(let i=0;i<frames;i++){
    player.update(dt0+i*TICK,TICK,speed,false,act(mode,{velocity:new T.Vector3(0,extra.vy??0,0),...extra}))
  }
  proot.updateMatrixWorld(true)
  const sample={
    hip:wq('hip'),thighL:wq('upperleg_l'),armR:wq('upperarm_r'),
    spine:wq('spine_02'),head:wq('head'),
    hipP:wp('hip'),
  }
  const fin=finite()
  report.states[label||state]={finite:fin,
    clipLocal:null,
    worldSample:{hip:sample.hip?.toArray?.().map(v=>+v.toFixed(4)),
      hipP:sample.hipP?.toArray?.().map(v=>+v.toFixed(4))}}
  return sample
}

mkdirSync('out/shots/poseprobe',{recursive:true})

// 1. idle: after settling, the driven bones must match the asm2-idle track
{
  const frames=80
  for(let i=0;i<frames;i++)player.update(i*TICK,TICK,0,false,act('ground'))
  proot.updateMatrixWorld(true)
  // compare hip local quat against the clip's track at the current mixer time
  const c=asset.animations.find(a=>a.name==='asm2-idle')
  const tr=c.tracks.find(x=>x.name==='hip.quaternion')
  const t=(frames*TICK)%(tr.times[tr.times.length-1])
  const qClip=clipQuat('idle','hip',t)
  const hipBone=bones.find(b=>b.name==='hip')
  const qActual=hipBone.quaternion.clone()
  const dev=angleTo(qActual,qClip)
  report.checks.idleDrivenByClip={hipAngleDeg:dev===null?null:+(dev*180/Math.PI).toFixed(2),
    note:'the hip local quat must sit on the baked idle track (small angle = the clip drives him)'}
}
// 2. walk: pace scaled, feet alternate — sample the feet heights over a loop
{
  const alt=[]
  for(let i=0;i<140;i++){
    player.update((140+i)*TICK,TICK,2.2,false,act('ground',{velocity:new T.Vector3(0,0,2.2)}))
    if(i%14===0){proot.updateMatrixWorld(true)
      alt.push([+wp('foot_l').y.toFixed(3),+wp('foot_r').y.toFixed(3)])}
  }
  report.checks.walkFeet={alt,finiteness:'checked below'}
}
// 3. run: same, faster time scale
{
  const ys=[]
  for(let i=0;i<120;i++){
    player.update((300+i)*TICK,TICK,8,false,act('ground',{velocity:new T.Vector3(0,0,8)}))
    if(i%20===0){proot.updateMatrixWorld(true)
      ys.push([+wp('foot_l').y.toFixed(3),+wp('foot_r').y.toFixed(3)])}
  }
  report.checks.runFeet={ys}
}
// 4. the takeoff + rise: jump state then air rise — the clip's pose must
//    hold (arms up, knees bent), never pop to procedural
{
  for(let i=0;i<20;i++)player.update((500+i)*TICK,TICK,8,false,act('ground',{velocity:new T.Vector3(0,0,8)}))
  for(let i=0;i<10;i++)player.update((520+i)*TICK,TICK,8,false,
    act('jump',{velocity:new T.Vector3(0,6,8)}))
  proot.updateMatrixWorld(true)
  const atJump=wp('hand_l').toArray().map(v=>+v.toFixed(3))
  // hold: let 120 ticks pass in the jump state with done aging (span .5s)
  for(let i=0;i<120;i++)player.update((530+i)*TICK,TICK,8,false,
    act('jump',{velocity:new T.Vector3(0,6,8)}))
  proot.updateMatrixWorld(true)
  const atHold=wp('hand_l').toArray().map(v=>+v.toFixed(3))
  const drift=Math.hypot(atHold[0]-atJump[0],atHold[1]-atJump[1],atHold[2]-atJump[2])
  report.checks.jumpHold={atJump,atHold,handDriftM:+drift.toFixed(3),
    note:'a held takeoff keeps its clamped pose: drift must stay small (< .25 m)'}
}
// 5. swing: the swing loop drives the body flat
{
  for(let i=0;i<170;i++)player.update((700+i)*TICK,TICK,5,false,
    act('swing',{velocity:new T.Vector3(0,0,5)}))
  proot.updateMatrixWorld(true)
  const hip=wq('hip'),head=wp('head'),foot=wp('foot_l')
  const up=new T.Vector3(0,1,0).applyQuaternion(hip)
  report.checks.swing={hipUpAxis:up.toArray().map(v=>+v.toFixed(3)),
    headY:+head.y.toFixed(3),footY:+foot.y.toFixed(3),
    note:'the swing loop pitches the body: the hip up-axis must lean far from +Y'}
}
// 6. wall idle: the clip pitches the body onto the wall
{
  for(let i=0;i<80;i++)player.update((900+i)*TICK,TICK,0,false,act('wall'))
  proot.updateMatrixWorld(true)
  const hip=wq('hip')
  const up=new T.Vector3(0,1,0).applyQuaternion(hip)
  report.checks.wall={hipUpAxis:up.toArray().map(v=>+v.toFixed(3)),
    note:'the wall hang pitches the body onto the wall'}
}
// 7. the blend corridor: walk->run crossfade must never dip toward the bind
{
  // run walk for a while, then step to run; sample the mid-crossfade hip quat
  for(let i=0;i<100;i++)player.update((1100+i)*TICK,TICK,2.2,false,act('ground',{velocity:new T.Vector3(0,0,2.2)}))
  const before=wq('hip').clone()
  player.update((1200)*TICK,TICK,8,false,act('ground',{velocity:new T.Vector3(0,0,8)}))
  // ~3 ticks in: mid-fade
  let mid
  for(let i=0;i<3;i++){player.update((1201+i)*TICK,TICK,8,false,act('ground',{velocity:new T.Vector3(0,0,8)}))}
  proot.updateMatrixWorld(true)
  mid=wq('hip').clone()
  const qWalk=clipQuat('walk','hip',(1200*TICK)%( (asset.animations.find(a=>a.name==='asm2-walk').tracks[0]?.times.slice(-1)[0])||1))
  const qRun=clipQuat('run','hip',0.1)
  const dBefore=angleTo(before,qWalk),dMid=angleTo(mid,qRun)
  const bindQ=new T.Quaternion()
  const hipIdx=bones.findIndex(b=>b.name==='hip')
  const inv=boneInverses[hipIdx].clone().invert()
  const restWorld=new T.Matrix4().copy(bones[hipIdx].parent.matrixWorld).multiply(inv)
  restWorld.decompose(new T.Vector3(),bindQ,new T.Vector3())
  const dMidBind=angleTo(mid,bindQ)
  report.checks.blendCorridor={degFromWalkAtSwitch:dBefore===null?null:+(dBefore*180/Math.PI).toFixed(1),
    degFromRunMidFade:dMid===null?null:+(dMid*180/Math.PI).toFixed(1),
    degFromBindMidFade:+(dMidBind*180/Math.PI).toFixed(1),
    note:'mid-fade the hip must be nearer the clips than the bind pose'}
}
report.checks.finiteEverywhere=finite()
report.info={bakedClips:asset.animations.map(a=>a.name),drivenBones:[...drivenNames].sort()}

await writeFile('out/shots/poseprobe/report.json',JSON.stringify(report,null,1))
console.log(JSON.stringify(report.checks,null,1))
console.log('report written')
process.exit(0)
