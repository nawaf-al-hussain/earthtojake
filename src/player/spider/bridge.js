// The swing bridge: Spider-Man moves with the game's own procedural rig.
//
// The rig every Swingverse character moves with — movement() and acrobat()
// driving Carla's skeleton, the beats of performance.js answering the same
// action the motor (or the wire, for someone remote) sent — is posed here
// alongside Spider-Man on a shadow of that skeleton, and his own Biped
// bones are retargeted onto it in every state. Every solver pose is an
// absolute frame built from movement directions — a thigh stands at a
// right angle to its own boot at mere rest — so the transfer's rest cannot
// be a boot: it is the rig's own rest stance, captured live on the first
// fully-weighted frame (the machine settles into idle first, the same
// frame the hips' place calibrates on). From then on the game joint's
// turn away from that stance, conjugated through a two-axis frame map —
// the limb axis (the direction to the next bone: down the leg, along the
// arm, up the spine) plus a second anatomical reference, the body's
// forward for vertical limbs and the body's up for horizontal ones, which
// pins the twist the limb axis alone leaves free — re-arms on the Biped
// bone's own bind:
//   W_biped = B_bind x M x G_cal^-1 x W_game x M^-1
// At the calibration the transfer is exact (Carla's idle answers
// Spider-Man at his bind); away from it the same anatomical turn about the
// same mapped axes carries, twist included. The hips follow in place as
// well as turn — the gait's sway, the crouch's drop and the swing's draw
// under tension live in the hip joint's position — scaled by the two
// rigs' statures around the same calibration. The clip layer only stands
// behind him: a build without the scene rig walks the pack's original
// clips, and a state's fade still eases the bridge weight for any such
// hand-back.
//
// The shadow runs whether he is on the web or not (its own state must track
// the same action the clips read, or the entries would start from nowhere),
// which costs what any full character costs — the game's normal price for
// one.
import * as T from 'three'
import {movement} from '../movement.js'

// The game rig's joint names and the Biped bones that answer them, parents
// before children: the retarget walks in this order, each bone's parent
// already carrying its blended turn. The forearm twists answer the game's
// lowerarm twists — two Biped bones each, so the sleeve reads as one.
const ALIAS=[
  ['hip','Bip001_Pelvis'],['spine_01','Bip001_Spine'],['spine_02','Bip001_Spine1'],
  ['spine_03','Bip001_Spine2'],['neck','Bip001_Neck'],['head','Bip001_Head'],
  ['shoulder_l','Bip001_L_Clavicle'],['upperarm_l','Bip001_L_UpperArm'],
  ['lowerarm_l','Bip001_L_Forearm'],['hand_l','Bip001_L_Hand'],
  ['lowerarm_twist_l','Bip001_L_ForeTwist'],['lowerarm_twist_l','Bip001_L_ForeTwist1'],
  ['shoulder_r','Bip001_R_Clavicle'],['upperarm_r','Bip001_R_UpperArm'],
  ['lowerarm_r','Bip001_R_Forearm'],['hand_r','Bip001_R_Hand'],
  ['lowerarm_twist_r','Bip001_R_ForeTwist'],['lowerarm_twist_r','Bip001_R_ForeTwist1'],
  ['upperleg_l','Bip001_L_Thigh'],['lowerleg_l','Bip001_L_Calf'],
  ['foot_l','Bip001_L_Foot'],['ball_l','Bip001_L_Toe0'],
  ['upperleg_r','Bip001_R_Thigh'],['lowerleg_r','Bip001_R_Calf'],
  ['foot_r','Bip001_R_Foot'],['ball_r','Bip001_R_Toe0'],
]

// A bone hierarchy cloned from a skeleton: fresh Bones, the same names and
// parents. Their transforms are rewritten by movement()'s own skeleton()
// from the bind, so the originals carry nothing that matters here.
function cloneHierarchy(bones){
  // All clones first, then the parenting walked parents-first — a skin's
  // bone list comes in any order, and movement()'s skeleton() builds its
  // joints in list order, so a child made before its parent would capture
  // a missing parent and crash the first pose.
  const made=new Map(bones.map(b=>[b,new T.Bone()]))
  for(const b of bones)made.get(b).name=b.name
  const roots=bones.filter(b=>!b.parent||!made.has(b.parent))
  const ordered=[]
  const walk=b=>{
    const copy=made.get(b)
    ordered.push(copy)
    const parent=b.parent&&made.get(b.parent)
    if(parent)parent.add(copy)
    for(const child of b.children??[])if(made.has(child))walk(child)
  }
  roots.forEach(walk)
  return ordered
}

// The chain product of a bone's current locals, up to (and excluding) its
// rig's walk root: its world turn and place in that root's frame. A walk
// that stops on a bone seeds the place from that joint's own place (the
// game rig carries the character's height in its top joint's local
// position); a stop on the bare group needs no seed — the chain under it
// already carries everything.
function chainOf(b,roots,qOut,pOut){
  const chain=[]
  let n=b
  while(n&&!roots.has(n)){chain.unshift(n);n=n.parent}
  const wq=new T.Quaternion()
  for(const link of chain)wq.multiply(link.quaternion)
  qOut.set(b,wq)
  if(pOut){
    const wp=new T.Vector3(),wq2=new T.Quaternion()
    if(n&&n.isBone){wp.copy(n.position);wq2.copy(n.quaternion)}
    for(const link of chain){
      wp.add(link.position.clone().applyQuaternion(wq2))
      wq2.multiply(link.quaternion)
    }
    pOut.set(b,wp)
  }
}

// The bridge. `shadow` is the game character's {bones,bind}; `spider` the
// Biped's own node subtree with its skeleton's bind entries and their
// order; `root` the player root the spider's bones hang in.
export function swingBridge({shadow,uniforms,feet,eyes,root,spider}){
  const bones=cloneHierarchy(shadow.bones)
  const table={bones,bind:shadow.bind}
  // The shadow's own feet and eyes: the gait writes its ground contacts
  // here, not into the clip layer's.
  const ownFeet=[new T.Vector3(),new T.Vector3()],ownEyes=new T.Vector3()
  const shadowRoot=new T.Group()
  shadowRoot.name='swing shadow'
  shadowRoot.add(...bones.filter(b=>!b.parent))
  const animate=movement({table,root:shadowRoot,uniforms,feet:ownFeet,eyes:ownEyes})

  const spiderBy=new Map(spider.nodes.map(b=>[b.name,b]))
  const bip001=spiderBy.get('Bip001')
  // Walk roots. The clones' parents are clones, not the pack's own bones —
  // matching against the pack's bone list would make every clone a root,
  // the chain products would stop at each bone, and the hips' place would
  // read local, not whole. The shadow's roots are the clones hanging
  // straight off the shadow group (its solver frame — skeleton() strips
  // the pack's rigging bake from the root joint, and the solvers write
  // that frame). The Biped's walk climbs through Bip001: the clip tracks
  // are authored under the node, and its own turn (the pack's rigging
  // bake) is part of the chain the skins hang from — the worlds must
  // carry it for the transfer's frames to read true directions.
  const shadowRoots=new Set(bones.filter(b=>!b.parent.isBone))
  const spiderRoots=new Set([bip001.parent])
  const hipJoint=bones.find(b=>b.name==='hip')
  // The Biped's boot worlds and places (its bind, in its own mesh frame).
  const spiderBootQ=new Map(),spiderBootP=new Map()
  for(const b of spider.nodes)chainOf(b,spiderRoots,spiderBootQ,spiderBootP)
  // The limb axis: the direction from the joint to its first child, in the
  // joint's own local frame — pose-invariant, since the children's places
  // never move. The forearm is a plain node the skin skips and answers the
  // same way; leaf bones (the twists, the Biped's head) ride their host's
  // or parent's limb.
  const limbAxis=(b,all)=>{
    const child=(b.children??[]).find(c=>all.has(c))
    if(!child)return null
    const v=child.position.clone()
    if(v.length()<1e-6)return null
    return v.normalize()
  }
  const boneSet=new Set(spider.nodes),cloneSet=new Set(bones)
  const spiderQOwned=new Set(ALIAS.map(([,b])=>b).concat([bip001?.name]))
  // The body's references in the Biped's bind frame: the forward along the
  // toe in front of the foot (flattened), the up as the frame's own.
  const bipFoot=spiderBy.get('Bip001_L_Foot')||spiderBy.get('Bip001_R_Foot')
  const bipToe=spiderBy.get('Bip001_L_Toe0')||spiderBy.get('Bip001_R_Toe0')
  const flat=v=>{const w=v.clone();w.y=0;return w.lengthSq()>1e-8?w.normalize():null}
  const fwdB0=(bipFoot&&bipToe&&flat(spiderBootP.get(bipToe)?.clone()
    .sub(spiderBootP.get(bipFoot))))||new T.Vector3(0,0,1)
  const upB0=new T.Vector3(0,1,0)
  // An orthonormal frame from a limb axis and a reference, with the other
  // reference as the fallback when the first runs parallel to the limb.
  const basisFrom=(limb,ref,other)=>{
    const x=limb.clone().normalize()
    const y=ref.clone().addScaledVector(x,-x.dot(ref))
    if(y.lengthSq()<1e-6)y.copy(other).addScaledVector(x,-x.dot(y))
    if(y.lengthSq()<1e-6)y.set(1,0,0).addScaledVector(x,-x.dot(y))
    y.normalize()
    const z=new T.Vector3().crossVectors(x,y)
    return new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(x,y,z))
  }
  // The Biped's rest stance: the bind is a stride — the legs bent, the
  // arms out — and Carla's idle must answer a stand, not a crouch. Each
  // limb bone's rest is therefore straightened off the bind: the leg chain
  // (thigh, shin, foot, toe) points down with the toe forward, the arms
  // hang from the bind's shoulders, and the torso keeps its bind frame
  // (already upright). Built sequentially down each chain, parents first,
  // so every rest world is consistent with its parent's.
  const BrefWorld=new Map([[bip001.name,bip001.quaternion.clone()]])
  const down=new T.Vector3(0,-1,0),fwdW=new T.Vector3(0,0,1)
  const LIMB=new Set(['upperleg_l','lowerleg_l','foot_l','ball_l',
    'upperleg_r','lowerleg_r','foot_r','ball_r',
    'upperarm_l','lowerarm_l','hand_l','lowerarm_twist_l','lowerarm_twist_r',
    'upperarm_r','lowerarm_r','hand_r'])
  // The statures' ratio, from the two rigs' thigh bones — a length against
  // a length, so every bake and every hidden scale on either side cancels.
  // The game side reads the bind's own joint places (distances are immune
  // to the rook pack's rotated, negated bind entries); the Biped's side
  // reads the boot places.
  const bindPlace=(bones,bind,name)=>{
    const b=bones.find(x=>x.name===name)
    const m=new T.Matrix4().copy(bind[bones.indexOf(b)]).invert()
    return new T.Vector3().setFromMatrixPosition(m)
  }
  const thighBip=spiderBootP.get(spiderBy.get('Bip001_L_Calf'))?.clone()
    .sub(spiderBootP.get(spiderBy.get('Bip001_L_Thigh'))).length()
  const thighG=bindPlace(shadow.bones,shadow.bind,'lowerleg_l')
    .sub(bindPlace(shadow.bones,shadow.bind,'upperleg_l')).length()
  const pairs=ALIAS.map(([cn,bn])=>{
    const sb=bones.find(b=>b.name===cn)
    const bb=spiderBy.get(bn)
    if(!sb||!bb)throw Error('swing bridge: missing bone '+cn+'/'+bn)
    const bq=spiderBootQ.get(bb)
    if(!bq)throw Error('swing bridge: missing boot '+cn+'/'+bn)
    let axisGame=limbAxis(sb,cloneSet)
    let axisBiped=limbAxis(bb,boneSet)
    // The forearm twists have no child of their own on the game side: they
    // ride the lowerarm's limb. The Biped's twist bones are leaves as
    // well: they ride the forearm's limb. Any other leaf rides its parent.
    if(!axisGame){
      const host=bones.find(x=>x.name===cn.replace('_twist',''))||sb.parent
      axisGame=host?limbAxis(host,cloneSet):null
    }
    if(!axisBiped){
      const side=bn.includes('_L_')?'L':'R'
      const host=spiderBy.get('Bip001_'+side+'_Forearm')||bb.parent
      axisBiped=host?limbAxis(host,boneSet):null
    }
    if(!axisGame||!axisBiped)
      throw Error('swing bridge: missing limb axis '+cn+'/'+bn+
        (axisGame?' (biped)':' (game)'))
    // The rest world: the bind for the torso and the shoulders, the
    // straightened pose for the limbs.
    const parentBref=BrefWorld.get(bb.parent?.name)||bip001.quaternion.clone()
    const bootLocal=spiderBootQ.get(bb.parent)?.clone().invert().multiply(bq)
      ||bq.clone()
    let Bref=bq
    if(LIMB.has(cn)){
      // The boot local, re-armed under the straightened parent, then turned
      // so the limb hangs down — or levels forward for the toe bones.
      const candidate=parentBref.clone().multiply(bootLocal)
      const limbW=candidate.clone().multiply(axisBiped).normalize()
      let target=cn.startsWith('foot')||cn.startsWith('ball')?fwdW:down
      // The hang, softened: an arm glued straight to the rib reads as a
      // mannequin. The upperarm leans a touch off the body (outward, along
      // its own clavicle's shoulder line), the forearm and the hand carry
      // a soft forward bend — the elbow's and the wrist's natural give.
      const side=cn.endsWith('_l')?'L':'R'
      if(cn.startsWith('upperarm')){
        const outFrame=BrefWorld.get('Bip001_'+side+'_Clavicle')
        const outDir=outFrame?outFrame.clone().multiply(axisBiped).normalize()
          :limbW.clone()
        target=down.clone().addScaledVector(outDir,0.14).normalize()
      }else if(cn.startsWith('lowerarm')&&!cn.includes('_twist')){
        target=down.clone().addScaledVector(fwdB0,0.14).normalize()
      }else if(cn.startsWith('hand')){
        target=down.clone().addScaledVector(fwdB0,0.36).normalize()
      }
      const R=new T.Quaternion().setFromUnitVectors(limbW,target)
      Bref=R.multiply(candidate)
    }
    BrefWorld.set(bb.name,Bref)
    // The second axes, in each bone's own local frame: the body's forward
    // for a vertical limb, the body's up for a horizontal one. The game's
    // forward reads off the jaw in front of the head, flattened; its up is
    // the frame's own.
    const gameJaw=bones.find(x=>x.name==='jaw')
    const gameHead=bones.find(x=>x.name==='head')
    let fwdG0=gameJaw&&gameHead?flat(gameJaw.position.clone()
      .sub(gameHead.position)):null
    if(!fwdG0)fwdG0=new T.Vector3(0,0,1)
    const upG0=new T.Vector3(0,1,0)
    const fwdB0l=fwdB0.clone().applyQuaternion(Bref.clone().invert())
    const upB0l=upB0.clone().applyQuaternion(Bref.clone().invert())
    const secG=Math.abs(axisGame.dot(upG0))>0.7?fwdG0:upG0
    const secGother=secG===upG0?fwdG0:upG0
    const secB=Math.abs(axisBiped.dot(upB0l))>0.7?fwdB0l:upB0l
    const secBother=secB===upB0l?fwdB0l:upB0l
    const parentName=bb.parent&&bb.parent.name
    return {sb,bb,Bref,axisGame,axisBiped,
      restLimb:Bref.clone().multiply(axisBiped).normalize(),
      // The arm hang: the rest local (what the bone reads when the body
      // stands at its rest stance) and the arm flag — the hang bias only
      // rides the arm pairs.
      restLocal:parentBref.clone().invert().multiply(Bref),
      isArm:/arm|hand/.test(cn),
      prevWg:null,hang:0,
      waited:0,
      secG,secGother,secB,secBother,
      calibrated:false,A:new T.Quaternion(),Minv:new T.Quaternion(),
      parent:spiderQOwned.has(parentName)?parentName:null}
  })
  let stature=thighBip&&thighG&&thighG>1e-6?thighBip/thighG:0
  // Turn and place workspaces, reused every frame.
  const shadowQ=new Map(),spiderQ=new Map(),shadowP=new Map()
  const qTarget=new T.Quaternion(),qLocal=new T.Quaternion()
  const qTurn=new T.Quaternion(),qRestNow=new T.Quaternion()
  const limbGW=new T.Vector3(),limbBW=new T.Vector3()
  const secGW=new T.Vector3(),secBW=new T.Vector3(),upTmp=new T.Vector3()
  const place=new T.Vector3(),invBip001=new T.Quaternion()
  const hipLive=new T.Vector3()
  const pelvisPair=pairs.find(p=>p.bb===spiderBy.get('Bip001_Pelvis'))
  let hipAnchor=0
  const hipAnchorV=new T.Vector3(),pelvisBoot=new T.Vector3()
  if(pelvisPair)pelvisBoot.copy(pelvisPair.bb.position)

  // Weight is eased by the caller through the state's fade. `reset` hands
  // the shadow the same fresh start the clips got.
  function apply(t,dt,speed,reset,rawAction,weight){
    // The wire's hand is a two-bit field (0..3); the solvers' arms are keyed
    // by side (±1). A value out of range is a sender's glitch — clamp here,
    // Spider-Man's side of the wire, and never touch the shared action.
    let action=rawAction
    if(action&&action.hand&&action.hand!==1&&action.hand!==-1)
      action={...action,hand:action.hand>0?1:-1}
    // movement works in the root's local space: same yaw, same place.
    shadowRoot.rotation.y=root.rotation.y
    shadowRoot.position.copy(root.position)
    animate(t,dt,speed,reset,action)
    if(weight<=0)return
    // The shadow's joint worlds, in its solver frame — the transfer reads
    // its turns here, the hips their place.
    for(const b of bones)chainOf(b,shadowRoots,shadowQ,shadowP)
    hipLive.copy(shadowP.get(hipJoint)??hipLive)
    // The spider's, from what the mixer wrote this frame (or the bind), in
    // its mesh frame.
    for(const b of spider.nodes)chainOf(b,spiderRoots,spiderQ)
    for(const pair of pairs){
      const {sb,bb}=pair
      // The calibration lands once the bridge is fully in: the rig's rest
      // stance, captured joint by joint, and the frame map that carries it
      // onto the Biped bone's bind.
      if(!pair.calibrated&&weight>.95){
        const Wg=shadowQ.get(sb)
        if(Wg){
          limbGW.copy(pair.axisGame).applyQuaternion(Wg)
          // The anatomical gate: the limb must point where the rest stance
          // puts it before the pair calibrates. The first fully-weighted
          // frames can still carry a solver transient — an arm spiked out
          // to the side would teach the transfer a wrong rest and swing
          // every later idle pose around it. The same limb on both rigs
          // agrees at the rest stance; a settled frame agrees, a spike
          // does not. A settle-time fallback catches any rig that never
          // agrees.
          pair.waited++
          if(limbGW.dot(pair.restLimb)>0.15||pair.waited>120){
            limbBW.copy(pair.axisBiped).applyQuaternion(pair.Bref)
            secGW.copy(pair.secG).applyQuaternion(Wg)
            secBW.copy(pair.secB).applyQuaternion(pair.Bref)
            const QgW=basisFrom(limbGW,secGW,upTmp.set(0,1,0))
            const QbW=basisFrom(limbBW,secBW,upTmp.set(0,1,0))
            const M=QbW.multiply(QgW.clone().invert())
            pair.A.copy(pair.Bref).multiply(M).multiply(Wg.clone().invert())
            pair.Minv.copy(M).invert()
            pair.GcalInv=Wg.clone().invert()
            pair.calibrated=true
          }
        }
      }
      if(!pair.calibrated)continue
      // The full-frame transfer: the game joint's turn away from the rig's
      // rest stance, re-armed on the Biped bone's bind, blended over what
      // the mixer wrote.
      qTarget.copy(pair.A).multiply(shadowQ.get(sb)).multiply(pair.Minv)
      const qParentWorld=pair.parent?spiderQ.get(spiderBy.get(pair.parent))
        :new T.Quaternion()
      qLocal.copy(qParentWorld).invert().multiply(qTarget)
      if(isFinite(qLocal.x+qLocal.y+qLocal.z+qLocal.w)){
        bb.quaternion.slerp(qLocal,weight)
        // The arm hang: at rest the game's arms carry an alert stance that
        // reads as a spread on a hanging figure, so the transferred turn
        // eases toward the straightened rest by how far the game's arms
        // are from their own rest — fully eased at the idle's slow sway,
        // untouched once the arms leave it (a swing's reach, a jump's
        // tuck), so the reach keeps everything the rig gives it.
        if(pair.isArm&&pair.GcalInv){
          // The arm hang rides the arms' own speed: a slow sway is the
          // idle's alert stance (eased toward the straightened rest), a
          // fast sweep is a walk's counterswing or a swing's whip (kept).
          qTurn.copy(pair.prevWg??shadowQ.get(sb)).invert()
            .multiply(shadowQ.get(sb))
          const speed=dt>0?2*Math.acos(Math.min(1,Math.abs(qTurn.w)))/dt:0
          const target=Math.max(0,1-speed/2.5)*0.75
          pair.hang+=(target-pair.hang)*0.15
          pair.prevWg=pair.prevWg||new T.Quaternion()
          pair.prevWg.copy(shadowQ.get(sb))
          if(pair.hang>0.01){
            qRestNow.copy(qParentWorld).invert().multiply(pair.Bref)
            bb.quaternion.slerp(qRestNow,pair.hang*weight)
          }
        }
        spiderQ.set(bb,qParentWorld.clone().multiply(bb.quaternion))
      }
    }
    // The hips' place: the anchor lands once the bridge is fully in (the
    // idle's standing hips), then the live hip place rides at the
    // statures' ratio as an offset from that rest, added around the
    // Pelvis's own boot local.
    if(pelvisPair&&stature){
      const hipP=shadowP.get(hipJoint)
      if(hipP){
        if(!hipAnchor&&weight>.95&&hipP.y>.3){
          hipAnchor=hipP.y
          hipAnchorV.copy(hipP)
        }
        if(hipAnchor){
          place.copy(hipP).sub(hipAnchorV).multiplyScalar(stature)
          invBip001.copy(bip001.quaternion).invert()
          place.applyQuaternion(invBip001).add(pelvisBoot)
          pelvisPair.bb.position.lerp(place,weight)
        }
      }
    }
  }
  return {apply,
    // The shadow's own gait: the ground contacts movement() writes for its
    // sound — the step side, a skid, a stunt — handed to the player so the
    // footsteps come from the rig, not from a clip's timeline.
    feet:ownFeet,
    // The game rig's hips in its solver frame: the character's travel lives
    // here when the root stands still (a preview drives the root by hand),
    // and the caller moves its own root by this much to honour the game's
    // contract — the root carries the travel, the hips only sway.
    hipPlace:hipLive,
    dispose(){for(const b of bones)b.parent?.remove(b)}}
}
