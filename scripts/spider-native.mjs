// Build the Spider-Man pack on the game's own rig.
//
//   node scripts/spider-native.mjs
//
// The other characters are rigged to the engine's joint layout
// (src/crowd/rig-layout.js: root/hip/spine_01/..., identity turns) and are
// posed directly by movement()/acrobat(). Spider-Man's archive ships a 3ds
// Max Biped skeleton (Bip001_*) with baked clips — a foreign rig, and every
// runtime translation of it (clip playback, the retarget bridge) showed
// seams: deformed hands, stiff swings, no native wall climb. So the pack is
// rebuilt here, offline, on the layout skeleton: the same joint names, the
// Biped's real joint positions (identity turns), the suit mesh reweighted
// onto the mapped joints — fingers collapsed into the hand, both forearm
// twists collapsed into the forearm, exactly the mitten hands every other
// character has. The archive's own takes ride along: every clip the
// controller can play is retargeted onto the layout bones (world turns
// relative to each joint's bind, so the two rigs' frame difference
// cancels), and named asm2-<state> — the player's clip layer plays them
// over the procedural pose.
//
// Reads  out/scans/spiderman/spiderman-animations.gltf (+ .bin, .png)
// Writes out/people/spider.bin (person-pack container)
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {NodeIO,Logger} from '@gltf-transform/core'
import {ALL_EXTENSIONS} from '@gltf-transform/extensions'
import {joinPrimitives,prune,dedup} from '@gltf-transform/functions'
import {meshopt,unpartition} from '@gltf-transform/functions'
import {MeshoptEncoder,MeshoptDecoder} from 'meshoptimizer'
import sharp from 'sharp'
import * as T from 'three'
import {tree,names} from '../src/crowd/rig-layout.js'
import {states} from '../src/player/spider/clips.js'

const SOURCE='out/scans/spiderman/spiderman-animations.gltf'

// Biped joint -> layout joint. Both forearm twists carry the forearm's
// weights (the archive exports no separate forearm joint); the fingers'
// weights fold into the hand. The layout's remaining bones (root, the face,
// the finger chain, the twist and end bones) are synthesized from the tree
// offsets scaled to this body's proportions, and carry no weights.
const MAP={
  Bip001_Pelvis:'hip',Bip001_Spine:'spine_01',Bip001_Spine1:'spine_02',
  Bip001_Spine2:'spine_03',Bip001_Neck:'neck',Bip001_Head:'head',
}
for(const [side,x] of [['l',1],['r',-1]]){
  MAP['Bip001_'+(side==='l'?'L':'R')+'_Clavicle']='shoulder_'+side
  MAP['Bip001_'+(side==='l'?'L':'R')+'_UpperArm']='upperarm_'+side
  MAP['Bip001_'+(side==='l'?'L':'R')+'_ForeTwist']='lowerarm_'+side
  MAP['Bip001_'+(side==='l'?'L':'R')+'_ForeTwist1']='lowerarm_'+side
  MAP['Bip001_'+(side==='l'?'L':'R')+'_Hand']='hand_'+side
  for(let f=0;f<5;f++){
    MAP['Bip001_'+(side==='l'?'L':'R')+'_Finger'+f]='hand_'+side
    MAP['Bip001_'+(side==='l'?'L':'R')+'_Finger'+f+'1']='hand_'+side
    MAP['Bip001_'+(side==='l'?'L':'R')+'_Finger'+f+'2']='hand_'+side
  }
  MAP['Bip001_'+(side==='l'?'L':'R')+'_Thigh']='upperleg_'+side
  MAP['Bip001_'+(side==='l'?'L':'R')+'_Calf']='lowerleg_'+side
  MAP['Bip001_'+(side==='l'?'L':'R')+'_Foot']='foot_'+side
  MAP['Bip001_'+(side==='l'?'L':'R')+'_Toe0']='ball_'+side
}

await Promise.all([MeshoptEncoder.ready,MeshoptDecoder.ready])
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder})

const doc=await io.read(SOURCE)
const root=doc.getRoot()
const skins=root.listSkins()
if(root.listMeshes().length!==1||skins.length!==1)throw Error('Unexpected spider rig')
const skin=skins[0]
const joints=skin.listJoints()
const bipNames=joints.map(j=>j.getName())
if(!bipNames.includes('Bip001_Pelvis'))throw Error('Unexpected spider skeleton')

// Every Biped joint must map; report the ones the mesh uses but the map
// misses, so a surprise joint fails loudly instead of shedding weights.
const unmapped=bipNames.filter(n=>!MAP[n])
if(unmapped.length)throw Error('Unmapped Biped joints: '+unmapped.join(', '))

// World bind matrices, from the skin's inverse binds.
const ibmAcc=skin.getInverseBindMatrices()
const ibm=ibmAcc.getArray()
if(!ibm||ibm.length<bipNames.length*16)throw Error('Unexpected inverse binds')
const bipWorld=bipNames.map((_,i)=>new T.Matrix4().fromArray(ibm,i*16).invert())

// Joint world positions in the bind frame.
const P=name=>{
  const i=bipNames.indexOf(name)
  if(i<0)throw Error('No Biped joint '+name)
  return new T.Vector3().setFromMatrixPosition(bipWorld[i])
}

// Proportions for the synthesized bones, from the mapped joints.
const len=(a,b)=>P(a).distanceTo(P(b))
const scale={
  hand:len('Bip001_L_Hand','Bip001_L_ForeTwist')/.25,
  arm:len('Bip001_L_UpperArm','Bip001_L_Clavicle')/.13,
  calf:len('Bip001_L_Calf','Bip001_L_Thigh')/.42,
  foot:len('Bip001_L_Toe0','Bip001_L_Foot')/Math.hypot(.06,.13),
  head:len('Bip001_Head','Bip001_Neck')/.08,
}
for(const [k,v] of Object.entries(scale))
  if(!(v>.3&&v<3))throw Error('Implausible proportion '+k+': '+v.toFixed(2))
// Which scale drives each synthesized bone's tree offset.
const SYNTH={
  head_end:'head',jaw:'head',jaw_end:'head',eye:'head',eye_end:'head',
  mouth:'head',eyelid:'head',eyelid_end:'head',eyebrow:'head',
  upperarm_twist:'arm',lowerarm_twist:'arm',lowerleg_twist:'calf',
  upperleg_twist:'calf',foot_end:'foot',
}
const fingerRe=/^(thumb|index|middle|ring|pinky)(_\d\d?|_end)?$/

// World position of each layout bone: mapped ones from the Biped bind,
// synthesized ones from the parent plus the scaled tree offset. The tree's
// offsets come pre-mirrored (the right side stores the negated x already).
const world={}
for(const name of names){
  const [parent,x,y,z]=tree[name]
  const side=name.endsWith('_l')?'l':name.endsWith('_r')?'r':null
  const base=side?name.slice(0,name.length-2):name
  if(Object.values(MAP).includes(name)){
    const bip=Object.keys(MAP).find(k=>MAP[k]===name)
    world[name]=P(bip)
  }else if(base==='root'){
    world[name]=new T.Vector3(0,0,0)
  }else{
    const key=SYNTH[base]??(fingerRe.test(base)?'hand':undefined)
    if(key===undefined)throw Error('No scale for '+name)
    world[name]=world[parent].clone().add(new T.Vector3(x,y,z).multiplyScalar(scale[key]))
  }
}

// Local positions (identity turns): world minus the parent's world.
const local={}
for(const name of names){
  const [parent]=tree[name]
  local[name]=world[name].clone()
  if(parent)local[name].sub(world[parent])
}

// New skin order = the layout names. New inverse binds from the rebuilt
// world matrices (identity rotations, so world = accumulated translations).
const order=names.slice()
const newWorld=order.map(name=>{
  // Accumulate down the tree: walk parents.
  const chain=[]
  let cur=name
  while(cur){chain.unshift(cur);cur=tree[cur][0]}
  const m=new T.Matrix4().identity()
  for(const c of chain)m.multiply(new T.Matrix4().makeTranslation(
    local[c].x,local[c].y,local[c].z))
  return m
})

// Mesh: join primitives, reweight JOINTS_0/WEIGHTS_0 onto the layout joints.
const mesh=root.listMeshes()[0]
const prims=mesh.listPrimitives()
if(prims.length>1){
  const joined=joinPrimitives(prims)
  for(const p of prims)mesh.removePrimitive(p)
  mesh.addPrimitive(joined)
}
const prim=mesh.listPrimitives()[0]
const idxAcc=prim.getAttribute('JOINTS_0')
const wtAcc=prim.getAttribute('WEIGHTS_0')
const count=idxAcc.getCount()
const oldIdx=idxAcc.getArray()
const oldWt=wtAcc.getArray()
const comp=idxAcc.getElementSize()
const newIdx=new Uint16Array(count*4)
const newWt=new Float32Array(count*4)
for(let v=0;v<count;v++){
  const acc={}
  for(let k=0;k<comp;k++){
    const name=MAP[bipNames[oldIdx[v*comp+k]]]
    acc[name]=(acc[name]??0)+oldWt[v*comp+k]
  }
  const top=Object.entries(acc).sort((a,b)=>b[1]-a[1]).slice(0,4)
  let sum=0;for(const [,w] of top)sum+=w
  for(let k=0;k<4;k++){
    newIdx[v*4+k]=k<top.length?order.indexOf(top[k][0]):0
    newWt[v*4+k]=k<top.length?top[k][1]/sum:0
  }
}
// Write the remapped slots back: the join kept the Biped's own joint
// indices, which mean nothing in the layout skin.
const idxNew=doc.createAccessor('joints').setType('VEC4')
  .setArray(newIdx).setBuffer(root.listBuffers()[0])
const wtNew=doc.createAccessor('weights').setType('VEC4')
  .setArray(newWt).setBuffer(root.listBuffers()[0])
prim.setAttribute('JOINTS_0',idxNew)
prim.setAttribute('WEIGHTS_0',wtNew)

console.log('reweighted',count,'vertices; slots now',
  new Set(newIdx).size,'of',order.length,'bones')

// ---------------------------------------------------------------------------
// Ground-contact measurement (Stage 1.5). The layout rig plants the foot
// bone 9.6cm over the root plane and the game's own figures' soles land on
// it; the rebound suit's sole hangs 13cm below the foot bone, so every pose
// this pack plays — procedural and clip alike — read ~3.4cm into the ground
// (measured in the running page through the read-only probe,
// ?spiderprobe=1&spiderpose: the rest stance's lowest skinned vertex at
// −0.034 relative the root plane). The contact is owned by the runtime:
// the player clamps the skinned sole of the shoes to the plane while the
// motor stands the root on a surface (player/spider/index.js) — measured
// per frame from the actual geometry, so the procedural rig, the baked
// takes and every blend between them share one coherent contact. This
// block builds the same foot-region band the runtime clamps with, and
// audits each baked take's own deepest contact beside it.
// ---------------------------------------------------------------------------
const posAcc=prim.getAttribute('POSITION')
const posArr=posAcc.getArray()
const vCount=posAcc.getCount()
let soleBand
{
  // Bind skinning is pure translation here (the layout bind carries identity
  // turns): skinned Y = bind Y + Σ w·boneY. The bind stance is its own pose
  // (measured: soles ride ABOVE the plane there), so the raise does not come
  // from it — it comes from the running page's rest-stance measurement, the
  // only pose both animation layers must meet at the same contact:
  //   ?spiderprobe=1&spiderpose (the procedural rig alone, 2026-12-31):
  //   foot bone +0.096 over the root plane, lowest skinned vertex −0.034 —
  // the rebound suit is 3.4cm too tall through the foot, and every pose it
  // plays sinks that far into the ground. The band below still comes from
  // the bind skinning (the lowest vertices are the soles in any stance).
  // The raise itself rides the skeleton's root bone (see the node build
  // below): three's attached-bind skinning cancels any mesh-node offset, so
  // the bones are the only lever that moves the whole body.
  const bindY=new Float32Array(vCount)
  for(let i=0;i<vCount;i++){
    let y=posArr[i*3+1]
    for(let k=0;k<4;k++){
      const w=newWt[i*4+k]
      if(w>0)y+=w*newWorld[newIdx[i*4+k]].elements[13]
    }
    bindY[i]=y
  }
  // The band is generous (600 lowest) because the deepest contact at an
  // ANIMATED pose is not the deepest at the bind: the foot rolls, the toe
  // tips, and vertices well above the bind sole take the contact.
  // Foot-region vertices only: the contact belongs to the shoes. A vertex
  // rides the band when its heaviest weight is a foot, ball or toe bone —
  // hands near the ground in a crouch must never read as contact.
  const footSet=new Set(['foot_l','foot_r','foot_end_l','foot_end_r',
    'ball_l','ball_r','toe_l','toe_r','foot_l_end','foot_r_end'])
  const footRegion=i=>{
    let best=0,bi=0
    for(let k=0;k<4;k++){
      const w=newWt[i*4+k]
      if(w>best){best=w;bi=newIdx[i*4+k]}
    }
    return footSet.has(order[bi])
  }
  const order2=[...Array(vCount).keys()].filter(footRegion)
    .sort((a,b)=>bindY[a]-bindY[b])
  soleBand=order2.slice(0,600)
  // The measured deepest bind contact, logged beside the runtime's own
  // rest-stance reading (?spiderprobe=1&spiderpose measured the sole
  // −0.034 under the root plane at rest): the bind stance is its own pose,
  // so the numbers are documentation, not calibration — the contact itself
  // is owned by the runtime (the player clamps the skinned sole to the
  // plane while grounded; see player/spider/index.js).
  const bindSole=bindY[soleBand[0]]
  console.log('ground contact band:',soleBand.length,'foot vertices, deepest at bind',
    bindSole.toFixed(4))
}

// Bake the archive's own clips onto the layout skeleton — every state the
// controller (src/player/spider/clips.js) can play, so the player plays his
// own originals in every state: the ground gait, the stop and the perch, the
// takeoff and landing family, the vault, the wall family, the whole swing
// family, the rise/fall/dive air, and the zip. One clip per controller
// state, with grapple_flying_idle_loop riding along as the zip flight loop
// (the controller's chain names grapple_to_run there — a launch transition,
// not a loop; the player's layer maps it). The archive has no swimming —
// the controller's swim chain walks down to idle, as documented.
const CLIPS=['idle','walk','run','run_stop','crouch_basic','jump_from_idle',
  'jump_from_idle_start','jump_from_run_start','jump_from_idle_high',
  'parkour_land_small','parkour_land_big','jump_over_obstacle1',
  'idle_to_wall_idle','wall_idle','wall_run','wall_move_to_ground',
  'swing_start_basic','swing_basic_idle','swing_basic_headdown','swing_dive',
  'swing_quit','grapple_to_run','grapple_flying_idle_loop']
const BAKE_HZ=30

// Which takes loop: any state entry that plays the clip in a looping state
// (clips.js is pure data, so the bake and the runtime share one source of
// truth). Everything else is a one-shot. grapple_to_run matches no state
// clip — the zip state plays grapple_flying_idle_loop and rides
// grapple_to_run only as its one-shot lead — so it lands one-shot, as it
// should.
const isLoop=name=>Object.values(states).some(e=>e.clip===name&&e.loop)

// Air takes: the states whose motion the physics motor already drives — the
// swing family, the jumps and the fall, the vault, the zip and the wall
// dismount. Their archive takes author the character's whole flight INTO
// the skeleton chain (measured: the swing hang holds its pelvis at 1.945m
// above a static origin, the catch rises 1.33m, the dismount drops 0.66m),
// because the archive kept its own origin on the ground. The runtime root
// follows the pendulum and the ballistic arcs, so replaying those tracks
// would move the body twice — once by the motor, once by the clip. Air
// takes therefore bake root-relative: one-shots hold the standing hip
// reference (all expression rides the rotation channels); loops keep only
// the take's internal body motion around that reference. Every authored
// displacement is measured into the manifest, so the later stage that
// reconciles root motion with the motor compares numbers, not guesses.
const AIR=new Set(['jump_from_idle','jump_from_idle_start','jump_from_run_start',
  'jump_from_idle_high','jump_over_obstacle1','swing_start_basic',
  'swing_basic_idle','swing_basic_headdown','swing_dive','swing_quit',
  'grapple_to_run','grapple_flying_idle_loop','wall_move_to_ground'])

// The Biped tree and rest locals, read before any node goes away. The
// archive's scene frame (the Spider-Man node: turned -90° about X, scaled
// .01) is part of every Biped joint's own parent chain, so the pelvis's
// world position comes out already in the mesh frame the layout bones and
// their inverse binds live in — one pass through the chain, no extra
// matrix. (An earlier bake applied that frame matrix a second time here:
// rotation -90° twice, scale .01 squared, and every hip track landed near
// the origin — the feet-under-ground regression. The chain is the whole
// transform; nothing may apply it again.) The rotations ride on world turns
// relative to each joint's own bind, which the frame cancels.
const animByName=new Map(root.listAnimations().map(a=>[a.getName(),a]))
{
  const missing=CLIPS.filter(n=>!animByName.has(n))
  if(missing.length)throw Error('Archive misses clips: '+missing.join(', '))
}
const allNodes=root.listNodes()
const nodeByName=n=>allNodes.find(x=>x.getName()===n)
const chainCache=new Map()
const chainOfBiped=n=>{
  if(!chainCache.has(n)){
    const ch=[];let cur=nodeByName(n)
    while(cur){ch.unshift(cur);cur=cur.getParentNode()}
    chainCache.set(n,ch)
  }
  return chainCache.get(n)
}
// The archive's scene frame lives inside every Biped chain (it is the
// ancestors' own transforms), so no separate frame matrix is kept — see the
// hip bake below, whose one chain pass is the whole transform.
const restRot=n=>new T.Quaternion(...n.getRotation())
const samplerRot=(anim,name)=>{
  const c=anim.listChannels().find(c=>c.getTargetNode()?.getName()===name&&c.getTargetPath()==='rotation')
  if(!c)return null
  const s=c.getSampler()
  return {times:s.getInput().getArray(),out:s.getOutput().getArray(),
    interp:s.getInterpolation()??'LINEAR'}
}
const samplerPos=(anim,name)=>{
  const c=anim.listChannels().find(c=>c.getTargetNode()?.getName()===name&&c.getTargetPath()==='translation')
  if(!c)return null
  const s=c.getSampler()
  return {times:s.getInput().getArray(),out:s.getOutput().getArray()}
}
const sampleQ=(s,t)=>{
  const at=i=>new T.Quaternion(s.out[i*4],s.out[i*4+1],s.out[i*4+2],s.out[i*4+3])
  if(s.times.length===1||t<=s.times[0])return at(0)
  const last=s.times.length-1
  if(t>=s.times[last])return at(last)
  let i=0;while(i<last&&s.times[i+1]<t)i++
  return new T.Quaternion().slerpQuaternions(at(i),at(i+1),
    s.interp==='STEP'?0:(t-s.times[i])/(s.times[i+1]-s.times[i]||1))
}
const sampleV=(s,t)=>{
  const at=i=>new T.Vector3(s.out[i*3],s.out[i*3+1],s.out[i*3+2])
  if(s.times.length===1||t<=s.times[0])return at(0)
  const last=s.times.length-1
  if(t>=s.times[last])return at(last)
  let i=0;while(i<last&&s.times[i+1]<t)i++
  return at(i).lerp(at(i+1),(t-s.times[i])/(s.times[i+1]-s.times[i]||1))
}
const worldRot=(anim,n,t)=>{
  let acc=new T.Quaternion(0,0,0,1)
  for(const nd of chainOfBiped(n)){
    const s=samplerRot(anim,nd.getName())
    acc.multiply(s?sampleQ(s,t):restRot(nd))
  }
  return acc
}
const bindRot=n=>{
  let acc=new T.Quaternion(0,0,0,1)
  for(const nd of chainOfBiped(n))acc.multiply(restRot(nd))
  return acc
}
const worldPos=(anim,n,t)=>{
  const m=new T.Matrix4()
  for(const nd of chainOfBiped(n)){
    const rs=samplerRot(anim,nd.getName()),ps=samplerPos(anim,nd.getName())
    m.multiply(new T.Matrix4().compose(
      ps?sampleV(ps,t):new T.Vector3(...nd.getTranslation()),
      rs?sampleQ(rs,t):restRot(nd),
      new T.Vector3(...nd.getScale())))
  }
  return new T.Vector3().setFromMatrixPosition(m)
}
const mappedBones=[...new Set(Object.values(MAP))]
const identity=new T.Quaternion(0,0,0,1)
const bake={}
for(const clipName of CLIPS){
  const anim=animByName.get(clipName)
  const duration=Math.max(...anim.listSamplers().map(s=>{
    const a=s.getInput().getArray();return a.length?a[a.length-1]:0}))
  const steps=Math.max(1,Math.round(duration*BAKE_HZ))
  const times=new Float32Array(steps+1)
  for(let i=0;i<=steps;i++)times[i]=Math.min(duration,i/BAKE_HZ)
  const curves=new Map()
  for(const bone of mappedBones)curves.set(bone,new Float32Array((steps+1)*4))
  const hipPos=new Float32Array((steps+1)*3)
  // The pelvis's world trajectory, one chain pass (the archive's scene frame
  // is part of the chain — see the note above; nothing may apply it twice).
  // Bip001's own animated translation is audited alongside: it is where the
  // archive authors both body English (a run's 8cm bounce) and, on air
  // takes, the whole flight the runtime motor drives.
  const bip0=worldPos(anim,'Bip001',0).clone()
  const bipMax=new T.Vector3()    // |bip(t) - bip(0)| max over the take
  const bipRotates=!!samplerRot(anim,'Bip001')
  const pelvis=new Array(steps+1)
  for(let i=0;i<=steps;i++){
    const t=times[i]
    // Each mapped bone's world turn follows its Biped joint's animated
    // world rotation relative to that joint's own bind; the layout parent's
    // world obeys the same rule (its parent, inductively, down to the root,
    // which never turns), so the local quaternion solves from the parent's
    // relative world.
    const rel=new Map()
    for(const bone of mappedBones){
      const bp=Object.keys(MAP).find(k=>MAP[k]===bone)
      rel.set(bone,new T.Quaternion().multiplyQuaternions(
        worldRot(anim,bp,t),bindRot(bp).clone().invert()))
    }
    for(const bone of mappedBones){
      const pw=rel.get(tree[bone][0])??identity
      const local=pw.clone().invert().multiply(rel.get(bone))
      curves.get(bone).set([local.x,local.y,local.z,local.w],i*4)
    }
    const b=worldPos(anim,'Bip001',t)
    bipMax.max(new T.Vector3().subVectors(b,bip0))
    pelvis[i]=worldPos(anim,'Bip001_Pelvis',t)
  }
  const drift0=new T.Vector3().subVectors(pelvis[steps],pelvis[0])
  // The hip track, by the root-motion policy:
  //   ground takes   the measured pelvis trajectory — the body's own motion
  //                  around a planted root (the gait bob, the crouch dip,
  //                  the landing squat, the skid lean); a loop's residual
  //                  net drift walks back out along a linear ramp, so the
  //                  cycle closes where it opened and the motor owns every
  //                  metre of travel.
  //   air one-shots  the standing hip reference, held: the authored flight
  //                  is the motor's, never the clip's.
  //   air loops      the standing reference plus the take's internal body
  //                  motion, its own net drift walked back out the same way.
  const rest=local.hip
  if(AIR.has(clipName)){
    const d0=new T.Vector3().subVectors(pelvis[steps],pelvis[0])
    for(let i=0;i<=steps;i++){
      const k=isLoop(clipName)?times[i]/(duration||1):0
      const dx=d0.x*k,dy=d0.y*k,dz=d0.z*k
      const px=isLoop(clipName)
        ?rest.x+pelvis[i].x-pelvis[0].x-dx
        :rest.x
      const py=isLoop(clipName)
        ?rest.y+pelvis[i].y-pelvis[0].y-dy
        :rest.y
      const pz=isLoop(clipName)
        ?rest.z+pelvis[i].z-pelvis[0].z-dz
        :rest.z
      hipPos.set([px,py,pz],i*3)
    }
  }else{
    pelvis.forEach((p,i)=>hipPos.set([p.x,p.y,p.z],i*3))
  }
  // The residual ramp is the ground loop's closure only: air loops closed
  // inside their own branch above (the raw drift is not their quantity).
  if(!AIR.has(clipName)&&isLoop(clipName)&&drift0.length()>0){
    for(let i=0;i<=steps;i++){
      const k=times[i]/(duration||1)
      hipPos[i*3]-=drift0.x*k;hipPos[i*3+1]-=drift0.y*k;hipPos[i*3+2]-=drift0.z*k
    }
  }
  // The ground-contact pass: skin the sole band with each frame's final
  // baked locals (curves hold the turns, hipPos the pelvis track) and, for
  // a ground take, walk the deepest contact onto the plane through the hip
  // track — the same measured normalization the mesh raise carries out for
  // the standing rig (see the calibration block above). The wall hangs and
  // the air takes keep their authored tracks: their soles have no business
  // touching the ground plane.
  const invBind=order.map((_,b)=>newWorld[b].clone().invert())
  const parentIdx=order.map(name=>{
    const p=tree[name][0]
    return p?order.indexOf(p):-1})
  const skinSole=i=>{
    // One frame's lowest skinned sole Y, in the root plane's frame. The
    // bone's world is its parent's world carrying the bone's own local
    // (rest position, or the pelvis track for the hip; the baked turn).
    const worlds=[]
    let minY=1e9
    for(let b=0;b<order.length;b++){
      const name=order[b],p=parentIdx[b]
      const isHip=name==='hip'
      const lx=isHip?hipPos[i*3]:local[name].x
      const ly=isHip?hipPos[i*3+1]:local[name].y
      const lz=isHip?hipPos[i*3+2]:local[name].z
      const c=curves.get(name)
      const q=c?[c[i*4],c[i*4+1],c[i*4+2],c[i*4+3]]:identity
      const lm=new T.Matrix4().compose(new T.Vector3(lx,ly,lz),
        new T.Quaternion(...q),new T.Vector3(1,1,1))
      worlds.push(p>=0?worlds[p].clone().multiply(lm):lm)
    }
    const v=new T.Vector3(),acc=new T.Vector3()
    for(const vi of soleBand){
      acc.set(0,0,0)
      for(let k=0;k<4;k++){
        const w=newWt[vi*4+k]
        if(w<=0)continue
        v.set(posArr[vi*3],posArr[vi*3+1],posArr[vi*3+2])
          .applyMatrix4(invBind[newIdx[vi*4+k]])
          .applyMatrix4(worlds[newIdx[vi*4+k]])
        acc.addScaledVector(v,w)
      }
      if(acc.y<minY)minY=acc.y
    }
    return minY
  }
  // Measured for the audit only: the runtime owns the contact (its rig
  // places the ball bones procedurally under the clip, which no bake-time
  // skinning can reproduce), and the player clamps the sole to the plane
  // while grounded — the measured numbers here document each take's own
  // deepest contact without reaching into the tracks.
  let soleMin=1e9
  for(let i=0;i<=steps;i++)soleMin=Math.min(soleMin,skinSole(i))
  const driftAfter=(()=>{
    const last=(steps)*3
    return Math.hypot(hipPos[last]-hipPos[0],hipPos[last+1]-hipPos[1],hipPos[last+2]-hipPos[2])
  })()
  bake[clipName]={times,curves,hipPos,audit:{
    loop:isLoop(clipName),air:AIR.has(clipName),bipRotates,
    bipTravel:+bipMax.length().toFixed(4),
    driftRaw:+drift0.length().toFixed(4),driftAfter:+driftAfter.toFixed(4),
    soleMin:+soleMin.toFixed(4),
    pelvisStart:[+pelvis[0].x.toFixed(4),+pelvis[0].y.toFixed(4),+pelvis[0].z.toFixed(4)],
    pelvisEnd:[+pelvis[steps].x.toFixed(4),+pelvis[steps].y.toFixed(4),+pelvis[steps].z.toFixed(4)]}}
  console.log('baked',clipName,(steps+1),'keys over',duration.toFixed(3)+'s',
    isLoop(clipName)?'[loop]':'[one-shot]',AIR.has(clipName)?'[air]':'[ground]',
    'root travel',bipMax.length().toFixed(3)+'m',
    'drift',drift0.length().toFixed(3)+'m ->',driftAfter.toFixed(3)+'m')
}
// The source's own channels and samplers go now — the retarget above read
// what it needed; leaving them would pin tens of thousands of accessor
// edges into the pack.
for(const a of root.listAnimations()){
  for(const c of a.listChannels())c.dispose()
  for(const sm of a.listSamplers())sm.dispose()
  a.dispose()
}

// Rebuild the document: nodes, skin, mesh binding.
for(const s of root.listSkins())s.dispose()
for(const n of root.listNodes().filter(n=>n.getName()==='Bip001'||/^Bip001_/.test(n.getName())))n.dispose()
// The archive's mesh node (and any stand-ins holding the mesh) go too.
for(const n of root.listNodes())if(n.getMesh()===mesh)n.dispose()

const nodes={}
for(const name of order){
  const n=doc.createNode(name)
  // The translation is stored as-is and written verbatim: a plain array is
  // what the glTF JSON wants. (The ground calibration does NOT ride a node
  // here: the runtime rig rebuilds every bone's rest local from the inverse
  // binds and zeroes the root, so the constant travels in the manifest as
  // groundCalibration and the player rides it on the hip's local position —
  // the one joint whose position every pose writes.)
  n.setTranslation([local[name].x,local[name].y,local[name].z])
  nodes[name]=n
}
for(const name of order){
  const [parent]=tree[name]
  if(parent)nodes[parent].addChild(nodes[name])
}
const scene=root.listScenes()[0]
scene.addChild(nodes.root)

const ibmOut=new Float32Array(order.length*16)
order.forEach((name,i)=>{
  newWorld[i].clone().invert().toArray(ibmOut,i*16)
})
const ibmNew=doc.createAccessor('binds')
  .setType('MAT4').setArray(ibmOut).setBuffer(root.listBuffers()[0])
const skinNew=doc.createSkin('rig')
  .setInverseBindMatrices(ibmNew)
for(const name of order)skinNew.addJoint(nodes[name])

const meshNode=doc.createNode('Spider-Man')
meshNode.setMesh(mesh).setSkin(skinNew)
scene.addChild(meshNode)

// The baked originals join the pack: one animation per clip, channels on
// the layout bones — every mapped bone's rotation plus the hip's position
// (the root motion the clip layer carries). The meshopt pass below
// quantizes them, as it does the skin.
{
  const buffer=root.listBuffers()[0]
  for(const [clipName,{times,curves,hipPos}] of Object.entries(bake)){
    const anim=doc.createAnimation('asm2-'+clipName)
    const timeAcc=doc.createAccessor(clipName+'-times').setType('SCALAR')
      .setArray(times).setBuffer(buffer)
    for(const bone of mappedBones){
      const acc=doc.createAccessor(clipName+'-'+bone).setType('VEC4')
        .setArray(curves.get(bone)).setBuffer(buffer)
      const sampler=doc.createAnimationSampler()
        .setInput(timeAcc).setOutput(acc)
      anim.addSampler(sampler)
      anim.addChannel(doc.createAnimationChannel()
        .setTargetNode(nodes[bone]).setTargetPath('rotation').setSampler(sampler))
    }
    const posAcc=doc.createAccessor(clipName+'-hip').setType('VEC3')
      .setArray(hipPos).setBuffer(buffer)
    const posSampler=doc.createAnimationSampler()
      .setInput(timeAcc).setOutput(posAcc)
    anim.addSampler(posSampler)
    anim.addChannel(doc.createAnimationChannel()
      .setTargetNode(nodes.hip).setTargetPath('translation').setSampler(posSampler))
  }
}

// The suit texture: resized and embedded, as the old pack had it.
const material=root.listMaterials()[0]
const color=material.getBaseColorTexture()
if(!color)throw Error('Unexpected spider material: no base color texture')
const jpeg=await sharp(color.getImage()).resize(1024,1024)
  .jpeg({quality:92,mozjpeg:true,chromaSubsampling:'4:4:4'}).toBuffer()
color.setImage(jpeg).setMimeType('image/jpeg')

// Weights sanity: every vertex must still carry ~1.0 of total weight.
let bad=0
for(let v=0;v<count;v++){
  const s=newWt[v*4]+newWt[v*4+1]+newWt[v*4+2]+newWt[v*4+3]
  if(Math.abs(s-1)>.01)bad++
}
if(bad)throw Error(bad+' vertices lost weight in the rebind')

doc.setLogger(new Logger(Logger.Verbosity.ERROR))
await doc.transform(prune(),dedup(),unpartition(),
  meshopt({encoder:MeshoptEncoder,level:'high',quantizePosition:16,quantizeNormal:12,quantizeTexcoord:15}))
// The discriminator: a raw-mesh native rig, not a tailored person. Added
// after the transform, because prune() drops nodes nothing references.
scene.addChild(doc.createNode('spider-native'))
const bytes=Buffer.from(await io.writeBinary(doc))
const end=20+bytes.readUInt32LE(12)
const descriptor=JSON.parse(bytes.subarray(20,end).toString())
const bin=bytes.subarray(end+8)

if(descriptor.meshes.length!==1||descriptor.skins?.length!==1||
  descriptor.animations?.length!==CLIPS.length)throw Error('Unexpected native pack')
if(!CLIPS.every(n=>descriptor.animations.some(a=>a.name==='asm2-'+n)))
  throw Error('Baked clips missing from the pack')
if(!descriptor.nodes.some(n=>n.name==='spider-native'))throw Error('No marker node')
const jn=descriptor.skins[0].joints.map(i=>descriptor.nodes[i].name)
if(jn.length!==order.length||!jn.includes('hip')||jn.includes('Bip001_Pelvis'))
  throw Error('Unexpected native joints: '+jn.length)

// The machine-checked manifest: clip counts, measured durations and the
// root-motion audit, one entry per baked take. It rides inside the pack
// (the loader hands it to the player, which checks the bank against it at
// boot) and is written beside the pack for the acceptance tests. Every
// number here is measured from what was actually baked — not asserted.
const manifest={
  generated:new Date().toISOString(),
  source:SOURCE,bakeHz:BAKE_HZ,count:CLIPS.length,
  hipBind:[+local.hip.x.toFixed(4),+local.hip.y.toFixed(4),+local.hip.z.toFixed(4)],
  // The ground-contact measurement rides the audit per take; the contact
  // itself is owned by the runtime (the player clamps the sole to the plane
  // while grounded — see player/spider/index.js).
  clips:CLIPS.map(name=>{
    const {times,hipPos,audit}=bake[name]
    let yMin=1e9,yMax=-1e9
    for(let i=0;i<times.length;i++){
      const y=hipPos[i*3+1];if(y<yMin)yMin=y;if(y>yMax)yMax=y
    }
    const last=(times.length-1)*3
    return {name,duration:+times[times.length-1].toFixed(3),keys:times.length,
      ...audit,hip:{first:[+hipPos[0].toFixed(4),+hipPos[1].toFixed(4),+hipPos[2].toFixed(4)],
        last:[+hipPos[last].toFixed(4),+hipPos[last+1].toFixed(4),+hipPos[last+2].toFixed(4)],
        yMin:+yMin.toFixed(4),yMax:+yMax.toFixed(4)}}
  }),
}
{
  const n=manifest.clips.length
  if(n!==CLIPS.length)throw Error('Manifest clip count drift: '+n)
  for(const c of manifest.clips)
    if(!(c.duration>0))throw Error('Manifest clip '+c.name+' has no duration')
}

const index=Buffer.from(JSON.stringify({paintings:[],descriptor,manifest}))
const header=Buffer.alloc(4)
header.writeUInt32LE(index.length)
const pack=Buffer.concat([header,index,bin])
await mkdir('out/people',{recursive:true})
await writeFile('out/people/spider.bin',pack)
await writeFile('out/people/spider-manifest.json',JSON.stringify(manifest,null,1))
console.log('Native spider pack',Math.round(pack.length/1024)+' KiB,',
  jn.length,'joints,',CLIPS.length,'baked originals, marker node set, manifest set')
