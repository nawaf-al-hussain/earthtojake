// The remap's footprint, measured: drive the fixed agent-venom rig through
// the same replay and skin each corner twice — once with the pre-fix
// weights (git stash rebuilt), once with the post-fix weights — on the
// same posed bones. The displacement isolates the weight re-homing alone.
// Also re-runs the stretched-membrane guard on the fixed pack.
import {readFile} from 'node:fs/promises'
import {NodeIO} from '@gltf-transform/core'
import {ALL_EXTENSIONS} from '@gltf-transform/extensions'
import {MeshoptEncoder,MeshoptDecoder} from 'meshoptimizer'
import * as T from 'three'
import {movement} from '../src/player/movement.js'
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
  return {bytes:out,descriptor}
}

async function loadSkin(file){
  const pack=await readFile(file)
  const {bytes,descriptor}=glb(pack)
  const doc=await io.readBinary(bytes)
  const root=doc.getRoot()
  const prim=root.listMeshes()[0].listPrimitives()[0]
  // POSITION is a normalized int16 (KHR_mesh_quantization): the glTF rule
  // decodes c/32767 with −32768 clamped to −1. That normalized space is the
  // pack's runtime space — the page's skeleton() rebuilds the rig from the
  // bind (IBM) and the rendered figure spans ±1 ≈ the body's metres — so
  // dequantize by the flag's own convention, not by accessor min/max.
  const posAcc=prim.getAttribute('POSITION')
  const raw=posAcc.getArray()
  const deq=Float32Array.from(raw,r=>Math.max(r/32767,-1))
  return {idx:prim.getAttribute('JOINTS_0').getArray(),
    wtArr:(()=>{const a=prim.getAttribute('WEIGHTS_0')
      return a.getNormalized()?Float32Array.from(a.getArray(),w=>w/255):a.getArray()})(),
    pos:deq,
    count:posAcc.getCount()}
}

const [oldS,newS]=await Promise.all([
  loadSkin(process.argv[2]??'/tmp/agent-venom-old.bin'),
  loadSkin(process.argv[3]??'out/people/agent-venom.bin')])
if(oldS.count!==newS.count)throw Error('Vertex counts differ: '+oldS.count+' vs '+newS.count)
{let mn=1e9,mx=-1e9
 for(let i=0;i<newS.pos.length;i++){if(newS.pos[i]<mn)mn=newS.pos[i];if(newS.pos[i]>mx)mx=newS.pos[i]}
 console.log('dequantized position bounds:',mn.toFixed(3),'..',mx.toFixed(3),'m')
 if(Math.abs(mn)>2||Math.abs(mx)>2.5)throw Error('Position dequantization implausible')}

// Rig build (the page's path) on the FIXED pack.
const pack=await readFile(process.argv[3]??'out/people/agent-venom.bin')
const doc=await io.readBinary(glb(pack).bytes)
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
const rigRoot=new T.Group();rigRoot.name='rig'
for(const b of bones)if(!b.parent||!b.parent.isBone)rigRoot.add(b)
rigRoot.updateMatrixWorld(true)
const ibm=skin.getInverseBindMatrices().getArray()
const inverses=skinJoints.map((_,i)=>new T.Matrix4().fromArray(ibm,i*16))
const bind=inverses.map(m=>m.clone().invert())
normalizeBind(bones,bind,inverses)
const bindY=name=>{
  const i=bones.findIndex(b=>b.name===name)
  const p=V(),q=Q(),s=V();bind[i].decompose(p,q,s);return Number.isFinite(p.y)?p.y:null
}
const ground=Math.min(...['foot_l','foot_r','ball_l','ball_r'].map(bindY).filter(v=>v!==null))
const pelvisY=bindY('hip')-ground
const table={bones,bind,pelvisY}
const u=v=>({value:v})
const uniforms={time:u(0),wind:u(.65),night:u(0),lit:u(1),
  look:u(new T.Vector4()),motion:u(new T.Vector4()),
  recognition:u(new T.Vector3()),flow:u(new T.Vector3()),
  curlLag:u(new T.Vector3()),damp:u(new T.Vector2(-1e4,0))}
const feet=[V(),V()],eyes=V()
const animate=movement({table,root:rigRoot,uniforms,feet,eyes})

// Precompute the skinning matrices' bind part: boneW = matrixWorld × bindInv
const bindInv=inverses
const boneW=bindInv.map(()=>new T.Matrix4())
const refresh=()=>{
  rigRoot.updateMatrixWorld(true)
  for(let i=0;i<bones.length;i++)boneW[i].multiplyMatrices(bones[i].matrixWorld,bindInv[i])
}

// Region per vertex: nearest among the joints that matter, from bind position.
const bindPos={}
names.forEach((n,i)=>{const p=V(),q=Q(),s=V();bind[i].decompose(p,q,s);bindPos[n]=p})
const regions=['shoulder_l','shoulder_r','upperarm_l','upperarm_r','spine_03','spine_02','spine_01','hip',
  'lowerarm_l','lowerarm_r','hand_l','hand_r','lowerarm_twist_l','lowerarm_twist_r']
const regionOf=v=>{
  const p=new T.Vector3(newS.pos[v*3],newS.pos[v*3+1],newS.pos[v*3+2])
  let best='other',bd=1e9
  for(const n of regions){
    const d=p.distanceTo(bindPos[n])
    if(d<bd){bd=d;best=n}
  }
  return bd<.14?best:'other'
}
const region=new Array(newS.count)
for(let v=0;v<newS.count;v++)region[v]=regionOf(v)

const maxDisp=new Float32Array(newS.count)
const out=new T.Vector3(),tmp=new T.Vector3()
const skinOnce=(idx,wt,v)=>{       // one corner, one weight set
  out.set(0,0,0)
  for(let k=0;k<4;k++){
    const w=wt[v*4+k];if(w===0)continue
    tmp.set(newS.pos[v*3],newS.pos[v*3+1],newS.pos[v*3+2]).applyMatrix4(boneW[idx[v*4+k]])
    out.addScaledVector(tmp,w)
  }
  return out
}
const PHASES=[['idle',120,0,{},true],['walk',180,2.55,{},true],['run',180,7.6,{},true],
  ['dash',180,12,{},true],['air',90,8,{mode:'air'},false],['swing',120,10,{mode:'swing'},false]]
const WARM=15      // frames dropped at each state's head (transition blend)
let frame=0,warmed=0
for(const [,steps,speed,extra,ground] of PHASES){
  for(let i=0;i<steps;i++,frame++){
    const act={mode:ground?'ground':extra.mode||'ground',move:speed>.5?'run':null,
      velocity:new T.Vector3(0,0,speed),windup:false,dive:false,impact:0,paused:false,...extra}
    animate(frame/60,1/60,speed,frame===0,act)
    if(i<WARM){warmed++;continue}
    refresh()
    for(let v=0;v<newS.count;v++){
      const a=skinOnce(oldS.idx,oldS.wtArr,v).clone()
      const b=skinOnce(newS.idx,newS.wtArr,v)
      const d=a.distanceTo(b)
      if(d>maxDisp[v])maxDisp[v]=d
    }
  }
}

// Aggregates.
const agg={}
for(let v=0;v<newS.count;v++){
  const r=region[v],d=maxDisp[v]
  ;(agg[r]??={n:0,sum:0,max:0,over:0})
  agg[r].n++;agg[r].sum+=d
  if(d>agg[r].max)agg[r].max=d
  if(d>.05)agg[r].over++
}
console.log('displacement (m) pre-fix vs post-fix weights, same posed bones — by region')
let sum=0,maxAll=0,overAll=0
for(const [r,a] of Object.entries(agg).sort((x,y)=>y[1].max-x[1].max)){
  console.log(r.padEnd(12),'n '+String(a.n).padStart(5),'mean '+(a.sum/a.n).toFixed(4),
    'max '+a.max.toFixed(4),'>5cm: '+a.over)
  sum+=a.sum;maxAll=Math.max(maxAll,a.max);overAll+=a.over
}
console.log('ALL'.padEnd(12),'n '+newS.count,'mean '+(sum/newS.count).toFixed(4),'max '+maxAll.toFixed(4),'>5cm: '+overAll)

// Membrane guard on the fixed pack (native-skin-probe's 1.25 m rule) at rest.
animate(0,1/60,0,true,{mode:'ground',move:null,velocity:new T.Vector3(),windup:false,dive:false,impact:0,paused:false})
for(let i=1;i<90;i++)animate(i/60,1/60,0,false,{mode:'ground',move:null,velocity:new T.Vector3(),windup:false,dive:false,impact:0,paused:false})
refresh()
const hipW=new T.Vector3()
bones[names.indexOf('hip')].getWorldPosition(hipW)
let worst=0,worstV=0
for(let v=0;v<newS.count;v++){
  const p=skinOnce(newS.idx,newS.wtArr,v)
  const d=p.distanceTo(hipW)
  if(d>worst){worst=d;worstV=v}
}
console.log('membrane guard (fixed pack, rest pose): worst vertex '+worst.toFixed(2)+' m from hips (guard 1.25)')
