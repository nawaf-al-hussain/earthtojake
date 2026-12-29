// The Claude-recommended first diagnostic on the SMU packs: joint
// participation + reach histograms, replayed with the game's own
// movement() and identical inputs, against the native references.
//
// Metrics, per state (idle / walk / run / dash / windup / air / swing /
// dive / land):
//   1. Joint drive matrix — per joint RMS angular speed (local = what
//      movement() writes, world = what the skin sees) × the skin load it
//      carries (dominant vertices, weight-mass share). Exposes Claude's
//      driven-but-no-weights and weighted-but-not-driven cells.
//   2. Reach histogram — |ankle target − thigh socket| ÷ bind chain length
//      per leg per frame on the ground states; >0.98 = the knee solve rides
//      its limit. Knee interior angle and the hip height it was solved at
//      are recorded too — the stride clamp lowers the hip instead of
//      over-reaching, so a lock hides as a crouch.
//   3. Participation — (Σω)²/Σω² effective moving joints per state, twice:
//      over the rig's motion (P_rig) and over the motion weighted by the
//      skin mass that actually follows it (P_skin).
//   4. Skin distribution — where each pack's weight mass lives, joint by
//      joint, native vs SMU: the fold's footprint on the visible motion.
//
// The rig is built exactly as the page builds it (skin-joint order bones,
// IBM bind, normalizeBind, per-pack pelvisY), driven through movement()
// on a treadmill root (stationary root, travelSpeed from the phase — the
// native-phases.mjs convention), dt 1/60, no reset between phases.
//
// Usage: node scripts/probe-stiffness.mjs spider gwen agent-venom spidervenom
import {readFile, writeFile} from 'node:fs/promises'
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
  return out
}

// The page's rig build (spider/index.js): bones in skin-joint order, bind
// from the IBM, normalizeBind, per-pack pelvisY.
async function buildPack(id){
  const pack=await readFile('out/people/'+id+'.bin')
  const doc=await io.readBinary(glb(pack))
  const root=doc.getRoot()
  const skin=root.listSkins()[0]
  const skinJoints=skin.listJoints()
  const jointNames=skinJoints.map(n=>n.getName())
  for(const name of names) if(!jointNames.includes(name))
    throw Error(id+': layout name missing from skin joints: '+name)
  const translations=new Map()
  for(const n of root.listNodes()) if(n.getTranslation())translations.set(n.getName(),n.getTranslation())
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
    const p=V(),q=Q(),s=V()
    bind[i].decompose(p,q,s)
    return Number.isFinite(p.y)?p.y:null
  }
  const hipY=bindY('hip')
  const ground=Math.min(...['foot_l','foot_r','ball_l','ball_r'].map(bindY).filter(v=>v!==null))
  const pelvisY=hipY!==null&&Number.isFinite(ground)?hipY-ground:undefined
  // Geometry the solvers read, from the normalized bind (world positions).
  const gi=Object.fromEntries(names.map((n,i)=>[n,i]))
  const bp=i=>{const p=V();bind[i].decompose(p,Q(),V());return p}
  const upper=bp(gi.upperleg_l).distanceTo(bp(gi.lowerleg_l))
  const lower=bp(gi.lowerleg_l).distanceTo(bp(gi.foot_l))
  const socket=bp(gi.hip).distanceTo(bp(gi.upperleg_l))
  const armUpper=bp(gi.upperarm_l).distanceTo(bp(gi.lowerarm_l))
  const armLower=bp(gi.lowerarm_l).distanceTo(bp(gi.hand_l))
  const shoulderOut=bp(gi.shoulder_l).distanceTo(bp(gi.upperarm_l))
  // Skin load per joint: dominant vertices + weight-mass share.
  const prim=root.listMeshes()[0].listPrimitives()[0]
  const idx=prim.getAttribute('JOINTS_0').getArray()
  const wtA=prim.getAttribute('WEIGHTS_0')
  const wnorm=wtA.getNormalized()
  const wt=wnorm?Float32Array.from(wtA.getArray(),w=>w/255):wtA.getArray()
  const count=prim.getAttribute('POSITION').getCount()
  const dominant=new Array(jointNames.length).fill(0)
  const mass=new Array(jointNames.length).fill(0)
  let massTotal=0
  for(let v=0;v<count;v++){
    let top=-1,topW=-1,any=false
    for(let k=0;k<4;k++){
      const w=wt[v*4+k];if(w<=0)continue
      any=true
      const j=idx[v*4+k]
      mass[j]+=w
      if(w>topW){topW=w;top=j}
    }
    if(any){dominant[top]++;massTotal+=topW}
  }
  return {id,bones,bind,pelvisY,rigRoot,jointNames,
    geometry:{pelvisY,upper:+upper.toFixed(4),lower:+lower.toFixed(4),
      reach:+(upper+lower).toFixed(4),socket:+socket.toFixed(4),
      armUpper:+armUpper.toFixed(4),armLower:+armLower.toFixed(4),
      armReach:+(armUpper+armLower).toFixed(4),shoulderOut:+shoulderOut.toFixed(4)},
    skin:{count,dominant,mass,massTotal,
      share:mass.map(m=>massTotal?m/massTotal:0)}}
}

const u=v=>({value:v})
const act=(speed,extra={})=>({mode:extra.mode??'ground',
  move:(extra.mode??'ground')==='ground'&&speed>.5?'run':null,
  velocity:new T.Vector3(0,0,speed),windup:!!extra.windup,dive:!!extra.dive,
  impact:extra.impact??0,paused:false})

// The replay: identical phases for every pack. Treadmill root (stationary,
// travelSpeed carries the state — the native-phases.mjs convention).
// `reach` marks the states whose leg solve runs (ground family).
const PHASES=[
  ['idle',120,0,{},true],
  ['walk',180,2.55,{},true],
  ['run',180,7.6,{},true],
  ['dash',180,12,{},true],
  ['windup',30,8,{windup:true},false],
  ['air',90,8,{mode:'air'},false],
  ['swing',120,10,{mode:'swing'},false],
  ['dive',60,12,{mode:'air',dive:true},false],
  ['land',30,6,{impact:.5},true],
]
const WARM=15      // frames dropped at each state's head (transition blend)
const DT=1/60

async function probePack(id){
  const pack=await buildPack(id)
  const {bones,bind,pelvisY,rigRoot}=pack
  const table={bones,bind,pelvisY}
  const uniforms={time:u(0),wind:u(.65),night:u(0),lit:u(1),
    look:u(new T.Vector4()),motion:u(new T.Vector4()),
    recognition:u(new T.Vector3()),flow:u(new T.Vector3()),
    curlLag:u(new T.Vector3()),damp:u(new T.Vector2(-1e4,0))}
  const feet=[V(),V()],eyes=V()
  const animate=movement({table,root:rigRoot,uniforms,feet,eyes})
  const rig=table.rig
  const legs=rig.legs
  const legNames=['l','r']
  // Online accumulators per state.
  const states={}
  for(const [tag] of PHASES) states[tag]={
    n:0,hipY:{sum:0,sq:0,min:1e9,max:-1e9},
    joints:Object.fromEntries(names.map(n=>[n,{ls:0,lsq:0,ws:0,wsq:0}])),
    legs:legNames.map(()=>({bins:new Array(8).fill(0),n:0,sum:0,min:1e9,max:-1e9,
      kneeSum:0,kneeMin:1e9,zMin:1e9,zMax:-1e9}))
  }
  const indexOf=Object.fromEntries(names.map((n,i)=>[n,i]))
  const qA=Q(),qB=Q(),pA=V(),pB=V(),pC=V()
  const angle=(a,b)=>{const d=Number.isFinite(a.dot(b))?a.dot(b):0
    return 2*Math.acos(Math.min(1,Math.abs(d)))}
  const prevLocal=new Map(),prevWorld=new Map()
  let frame=0
  for(const [tag,steps,speed,extra,ground] of PHASES){
    const st=states[tag]
    for(let i=0;i<steps;i++,frame++){
      animate(frame*DT,DT,speed,frame===0,act(speed,extra))
      rigRoot.updateMatrixWorld(true)
      // Joint drive: local = what movement() wrote (the solver's intent),
      // world = what the skin actually sees. Deltas vs the previous frame.
      for(const name of names){
        const b=bones[indexOf[name]]
        const curLocal=qA.copy(b.quaternion)
        const curWorld=b.getWorldQuaternion(qB)
        const pl=prevLocal.get(name),pw=prevWorld.get(name)
        if(pl&&i>=WARM){
          const j=st.joints[name]
          const local=angle(pl,curLocal),world=angle(pw,curWorld)
          j.ls+=local;j.lsq+=local*local
          j.ws+=world;j.wsq+=world*world
        }
        prevLocal.set(name,curLocal.clone())
        prevWorld.set(name,curWorld.clone())
      }
      if(i<WARM)continue
      st.n++
      // Hip height: the stride clamp lowers the pelvis instead of letting
      // the leg over-reach — the crouch is where a lock hides.
      const hipY=bones[indexOf['hip']].position.y
      st.hipY.sum+=hipY;st.hipY.sq+=hipY*hipY
      if(hipY<st.hipY.min)st.hipY.min=hipY
      if(hipY>st.hipY.max)st.hipY.max=hipY
      if(!ground)continue
      // Leg IK demand: the same start/end the stride solve used this frame.
      for(let s=0;s<2;s++){
        const leg=legs[s],L=st.legs[s]
        const d=leg.hip.distanceTo(leg.ankle)
        const ratio=leg.reach>1e-6?d/leg.reach:0
        const bin=ratio>=.98?7:ratio>=.95?6:ratio>=.92?5:ratio>=.85?4:ratio>=.75?3:ratio>=.6?2:ratio>=.4?1:0
        L.bins[bin]++;L.n++;L.sum+=ratio
        if(ratio<L.min)L.min=ratio
        if(ratio>L.max)L.max=ratio
        // knee interior angle: thigh, knee apex, foot
        bones[indexOf['upperleg_'+legNames[s]]].getWorldPosition(pA)
        bones[indexOf['lowerleg_'+legNames[s]]].getWorldPosition(pB)
        bones[indexOf['foot_'+legNames[s]]].getWorldPosition(pC)
        const a=pA.clone().sub(pB).normalize(),c=pC.clone().sub(pB).normalize()
        const knee=Math.acos(Math.min(1,Math.abs(a.dot(c))))*180/Math.PI
        L.kneeSum+=knee
        if(knee<L.kneeMin)L.kneeMin=knee
        // achieved stride: the ankle target's travel through the state
        if(leg.ankle.z<L.zMin)L.zMin=leg.ankle.z
        if(leg.ankle.z>L.zMax)L.zMax=leg.ankle.z
      }
    }
  }
  // Fold the accumulators into the report shape.
  const jointStats={}
  for(const name of names){
    const perState={}
    for(const [tag] of PHASES){
      const j=states[tag].joints[name]
      const n=states[tag].n
      perState[tag]={
        local:n?Math.sqrt(j.lsq/n)*180/Math.PI:0,
        world:n?Math.sqrt(j.wsq/n)*180/Math.PI:0
      }
    }
    const dominant=pack.skin.dominant[indexOf[name]]
    const share=pack.skin.share[indexOf[name]]
    jointStats[name]={dominant,massShare:share,perState}
  }
  const legStats={}
  for(const [tag,,speed,,ground] of PHASES){
    const st=states[tag]
    legStats[tag]={
      reach:ground?st.legs.map(L=>({
        n:L.n,mean:L.sum/L.n,min:L.min,max:L.max,
        lock:L.bins[7]/L.n,near:(L.bins[6]+L.bins[7])/L.n,
        bins:L.bins,kneeMean:L.kneeSum/L.n,kneeMin:L.kneeMin})):null,
      hipY:{mean:st.hipY.sum/st.n,sd:Math.sqrt(Math.max(0,st.hipY.sq/st.n-(st.hipY.sum/st.n)**2)),
        min:st.hipY.min,max:st.hipY.max},
      stride:ground?st.legs.map(L=>+(L.zMax-L.zMin).toFixed(3)):null
    }
  }
  return {id,vertices:pack.skin.count,geometry:pack.geometry,
    joints:jointStats,legs:legStats,skin:pack.skin}
}

const packs=process.argv.slice(2).length?process.argv.slice(2):['spider','gwen','agent-venom','spidervenom']
const results=[]
for(const id of packs){
  process.stdout.write('probing '+id+'... ')
  results.push(await probePack(id))
  console.log('done')
}

// --- classification: Claude's two matrix cells ------------------------------
const DRIVE=15, LOAD=0.005, SLOW=3, REFDRIVE=8
const foldAudit=['spine_01','spine_02','shoulder_l','shoulder_r','neck',
  'ball_l','ball_r','upperarm_twist_l','upperarm_twist_r','lowerarm_twist_l','lowerarm_twist_r',
  'upperleg_twist_l','upperleg_twist_r']
const stateDrive=(j,kind)=>Math.max(...Object.values(j.perState).map(s=>s[kind]))
const refs=results.filter(r=>r.id==='spider'||r.id==='gwen')
const report=results.map(r=>{
  const flags={drivenNoWeights:[],weightedNotDriven:[]}
  for(const [name,j] of Object.entries(r.joints)){
    const world=stateDrive(j,'world'),local=stateDrive(j,'local')
    if(world>=DRIVE&&j.massShare<LOAD)flags.drivenNoWeights.push({name,world:+world.toFixed(1),share:+j.massShare.toFixed(4)})
    if(j.massShare>=0.01&&local<SLOW)flags.weightedNotDriven.push({name,local:+local.toFixed(1),share:+j.massShare.toFixed(3)})
  }
  // native-relative: weighted slots native drives hard but this pack doesn't
  const frozen=[]
  for(const [name,j] of Object.entries(r.joints)){
    if(j.massShare<0.01)continue
    const local=stateDrive(j,'local')
    const bestRef=Math.max(...refs.map(ref=>stateDrive(ref.joints[name]??{perState:{}},'local')||0))
    if(local<SLOW&&bestRef>=REFDRIVE)frozen.push({name,local:+local.toFixed(1),ref:+bestRef.toFixed(1)})
  }
  return {id:r.id,flags,frozen,foldAudit:Object.fromEntries(foldAudit.map(n=>{
    const j=r.joints[n]
    return [n,{local:+stateDrive(j,'local').toFixed(1),world:+stateDrive(j,'world').toFixed(1),
      share:+j.massShare.toFixed(4),dominant:j.dominant}]
  }))}
})

// --- participation ----------------------------------------------------------
const FLOOR=1 // deg/s: joints below this are numerically still
function participation(r,kind,weighted){
  const out={}
  for(const [tag] of PHASES){
    let sum=0,sq=0
    for(const j of Object.values(r.joints)){
      const w=j.perState[tag][kind]
      if(w<=FLOOR)continue
      const x=weighted?w*Math.min(1,j.massShare*20):w
      sum+=x;sq+=x*x
    }
    out[tag]=sq>0?+(sum*sum/sq).toFixed(1):0
  }
  return out
}
const participationTable=results.map(r=>({id:r.id,
  rig:participation(r,'world',false),skin:participation(r,'world',true),
  localRig:participation(r,'local',false)}))

// --- console readout ---------------------------------------------------------
const line=(a,b)=>a.padEnd(34)+b
console.log('\n==== GEOMETRY (normalized bind) ====')
for(const r of results){const g=r.geometry
  console.log(line(r.id,'pelvisY '+g.pelvisY.toFixed(3)+' | legs '+g.upper+'/'+g.lower
    +' (reach '+g.reach+') | socket '+g.socket+' | arms '+g.armUpper+'/'+g.armLower
    +' (reach '+g.armReach+')'))}
console.log('\n==== HIP HEIGHT per state (the clamp crouches instead of locking) ====')
for(const r of results){
  const parts=PHASES.map(([tag])=>{
    const h=r.legs[tag].hipY
    return tag+' '+h.mean.toFixed(3)+'(min '+h.min.toFixed(3)+')'
  })
  console.log(line(r.id+' hipY (pelvis '+r.geometry.pelvisY.toFixed(3)+')',parts.join('  ')))
}
console.log('\n==== ACHIEVED STRIDE (ankle target z travel, m, walk/run/dash) ====')
for(const r of results)
  console.log(line(r.id,'walk '+r.legs.walk.stride.join('/')+' | run '+r.legs.run.stride.join('/')
    +' | dash '+r.legs.dash.stride.join('/')))
console.log('\n==== REACH ground states (lock >0.98 %, near >0.95 %, knee° mean/min, per leg) ====')
for(const r of results)for(const tag of ['idle','walk','run','dash','land']){
  const L=r.legs[tag].reach
  console.log(line(r.id+' '+tag,
    'lock '+(L[0].lock*100).toFixed(1)+'%/'+(L[1].lock*100).toFixed(1)+'%'
    +'  near '+(L[0].near*100).toFixed(1)+'%/'+(L[1].near*100).toFixed(1)+'%'
    +'  knee '+L[0].kneeMean.toFixed(0)+'/'+L[0].kneeMin.toFixed(0)+'° · '+L[1].kneeMean.toFixed(0)+'/'+L[1].kneeMin.toFixed(0)+'°'
    +'  maxRatio '+Math.max(L[0].max,L[1].max).toFixed(3)))
}
console.log('\n==== PARTICIPATION (effective moving joints, floor '+FLOOR+' deg/s) ====')
for(const p of participationTable)
  console.log(line(p.id,'idle '+p.rig.idle+' | walk '+p.rig.walk+' | run '+p.rig.run+' | dash '+p.rig.dash
    +' | swing '+p.rig.swing+' | dive '+p.rig.dive
    +'  || skin-carried: run '+p.skin.run+' | swing '+p.skin.swing))
console.log('\n==== DRIVEN BUT NO WEIGHTS (world ≥'+DRIVE+'°/s, mass share <'+LOAD+') ====')
for(const r of report)console.log(line(r.id,r.flags.drivenNoWeights.length?
  r.flags.drivenNoWeights.map(f=>f.name+'('+f.world+'°/s, share '+f.share+')').join(' '):'none'))
console.log('\n==== WEIGHTED BUT NOT DRIVEN (mass ≥1%, local <'+SLOW+'°/s) ====')
for(const r of report)console.log(line(r.id,r.flags.weightedNotDriven.length?
  r.flags.weightedNotDriven.map(f=>f.name+'('+f.local+'°/s, share '+f.share+')').join(' '):'none'))
console.log('\n==== NATIVE-FROZEN (bound, still here, native drives it) ====')
for(const r of report)console.log(line(r.id,r.frozen.length?
  r.frozen.map(f=>f.name+'('+f.local+'°/s vs ref '+f.ref+'°/s)').join(' '):'none'))

// Skin distribution over the weighted slots: where the mass lives, per pack.
console.log('\n==== SKIN DISTRIBUTION (dominant-vertex share %, weighted slots) ====')
const weightedJoints=Object.entries(results[0].joints)
  .filter(([,j])=>j.massShare>=0.005)
  .map(([n,j])=>[n,j.massShare])
  .sort((a,b)=>b[1]-a[1]).map(([n])=>n)
console.log('joint'.padEnd(18)+results.map(r=>r.id.slice(0,13).padEnd(14)).join(''))
for(const name of weightedJoints){
  const cells=results.map(r=>{
    const j=r.joints[name]
    const s=(j.massShare*100).toFixed(1).padStart(5)
    const d=String(j.dominant)
    return (s+'%/'+d).padEnd(14)
  })
  console.log(name.padEnd(18)+cells.join(''))
}
console.log('\n==== FOLD AUDIT (Claude Q1 joints: drive °/s local/world, mass share) ====')
for(const r of report){
  console.log('-- '+r.id)
  for(const [n,f] of Object.entries(r.foldAudit))
    console.log('   '+n.padEnd(20)+'local '+String(f.local).padStart(7)+'°/s  world '+String(f.world).padStart(7)+'°/s  share '+(f.share*100).toFixed(2)+'%  dominant '+f.dominant)
}

await writeFile('out/probe-stiffness.json',
  JSON.stringify({at:new Date().toISOString(),phases:PHASES,dt:DT,warm:WARM,
    packs:results,classification:report,participation:participationTable},null,1))
console.log('\nfull matrices -> out/probe-stiffness.json')
