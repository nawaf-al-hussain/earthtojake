// The swing bridge: Spider-Man moves with the game's own procedural rig.
//
// The rig every Swingverse character moves with — movement() and acrobat()
// driving Carla's skeleton, the beats of performance.js answering the same
// action the motor (or the wire, for someone remote) sent — is posed here
// alongside Spider-Man on a shadow of that skeleton, and his own Biped
// bones are retargeted onto it in every state. The turn carries as a
// semantic rotation: each rig expresses a pose as a turn against its own
// raw bind — the game solvers compose every joint's goal as
// `rotation × its raw bind world`, and the pack's clips turn the Biped the
// same way against its own — so the game joint's semantic turn, read off
// its live world, re-applies against the Biped bone's bind through a
// per-pair constant read once from the two packs' bind entries. The hips
// follow in place as well as turn — the gait's sway, the crouch's drop and
// the swing's draw under tension live in the hip joint's position — scaled
// by the two rigs' statures, anchored on Carla's idle stance. The clip
// layer only stands behind him: a build without the scene rig (no shadow
// to pose from) walks the pack's original clips, and a state's fade still
// eases the bridge weight for any such hand-back.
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
  // The Biped's walk climbs through Bip001: the clip tracks are authored
  // under the node, and its own turn (the pack's rigging bake) is part of
  // the chain the skins hang from — the worlds must carry it for the
  // aimed limbs to read true directions.
  const spiderRoots=new Set([bip001.parent])
  // Walk roots. The clones' parents are clones, not the pack's own bones —
  // matching against the pack's bone list would make every clone a root,
  // the chain products would stop at each bone, and the hips' place would
  // read local, not whole. The shadow's roots are the clones hanging
  // straight off the shadow group (its solver frame — skeleton() strips
  // the pack's rigging bake from the root joint, and the solvers write
  // that frame).
  const shadowRoots=new Set(bones.filter(b=>!b.parent.isBone))
  // The Biped's walk climbs through Bip001: the clip tracks are authored
  // under the node, and its own turn (the pack's rigging bake) is part of
  // the chain the skins hang from — the worlds must carry it for the
  // aimed limbs to read true directions.
  const hipJoint=bones.find(b=>b.name==='hip')
  let stature=0,hipAnchor=0
  // Each pair carries one of two turn mappings, read off the rigs at
  // boot. The torso joints (hip through head, the clavicles) are posed by
  // the solvers as small turns away from their boot locals, and the pack's
  // clips turn the Biped the same way against its own — those transfer
  // through the two boots' ratio. The limbs are posed as absolute frames
  // built from the limb's direction (the leg solver aims the thigh, shin
  // and foot at the solved ankle; the swing does the same for the arms),
  // so a limb transfers by direction instead: the Biped bone's own limb
  // axis is aimed at the game joint's, in world terms, with the parent
  // chain carried so each local lands in its parent's frame.
  const spiderBootQ=new Map(),spiderBootP=new Map()
  for(const b of spider.nodes)chainOf(b,spiderRoots,spiderBootQ,spiderBootP)
  const shadowBootQ=new Map(),shadowBootP=new Map()
  for(const b of bones)chainOf(b,shadowRoots,shadowBootQ,shadowBootP)
  // Every solver pose is a frame built from a movement direction — the
  // legs aim at the solved ankle, the arms at the swing's reach, the hips
  // and spine at the body's forward and up — so every pair transfers by
  // direction: the Biped bone's own limb axis is aimed at the game joint's.
  const AIM=new Set(ALIAS.map(([c])=>c))
  // The limb axis: the direction from the joint to its first child, in the
  // joint's own boot frame — the axis the solver's frames and the aim both
  // read. The forearm is a plain node the skin skips, and its boot answers
  // the same way; a bone with no child (the twists' ends) aims along its
  // parent limb's axis, handed in below.
  const limbAxis=(b,bootP,bootQ,all)=>{
    const child=(b.children??[]).find(c=>all.has(c))
    if(!child)return null
    const v=bootP.get(child)?.clone().sub(bootP.get(b))
    if(!v||v.length()<1e-6)return null
    const q=bootQ.get(b)
    return q?v.applyQuaternion(q.clone().invert()).normalize():null
  }
  const boneSet=new Set(spider.nodes),cloneSet=new Set(bones)
  const spiderQOwned=new Set(ALIAS.map(([,b])=>b).concat([bip001?.name]))
  const pairs=ALIAS.map(([cn,bn])=>{
    const sb=bones.find(b=>b.name===cn)
    const bb=spiderBy.get(bn)
    if(!sb||!bb)throw Error('swing bridge: missing bone '+cn+'/'+bn)
    const gq=shadowBootQ.get(sb),bq=spiderBootQ.get(bb)
    if(!gq||!bq)throw Error('swing bridge: missing boot '+cn+'/'+bn)
    const aim=AIM.has(cn)
    const parentName=bb.parent&&bb.parent.name
    const pair={sb,bb,aim,
      parent:spiderQOwned.has(parentName)?parentName:null}
    if(aim){
      pair.axisGame=limbAxis(sb,shadowBootP,shadowBootQ,cloneSet)
      pair.axisBiped=limbAxis(bb,spiderBootP,spiderBootQ,boneSet)
      // The forearm twists have no child of their own on the game side:
      // they ride the lowerarm's limb. The Biped's twist bones are leaves
      // as well: they ride the forearm's limb.
      if(!pair.axisGame){
        const host=bones.find(x=>x.name===cn.replace('_twist',''))
        pair.axisGame=host&&limbAxis(host,shadowBootP,shadowBootQ,cloneSet)
      }
      if(!pair.axisBiped){
        const side=bn.includes('_L_')?'L':'R'
        const host=spiderBy.get('Bip001_'+side+'_Forearm')
        pair.axisBiped=host&&limbAxis(host,spiderBootP,spiderBootQ,boneSet)
      }
      if(!pair.axisGame||!pair.axisBiped)
        throw Error('swing bridge: missing limb axis '+cn+'/'+bn+
          (pair.axisGame?' (biped)':' (game)'))
    }else{
      // The torso transfer: the same anatomical turn, conjugated through
      // the rotation that maps the game joint's rest-frame axes onto the
      // Biped bone's (aligned by the limb axis — the direction to the next
      // bone, up the spine, down the leg), then applied against the Biped
      // bone's own boot.
      pair.axisGame=limbAxis(sb,shadowBootP,shadowBootQ,cloneSet)
      pair.axisBiped=limbAxis(bb,spiderBootP,spiderBootQ,boneSet)
      // Leaf bones (the Biped's head carries no child): a leaf rides its
      // parent's limb direction.
      if(!pair.axisGame&&sb.parent&&shadowBootQ.has(sb.parent))
        pair.axisGame=limbAxis(sb.parent,shadowBootP,shadowBootQ,cloneSet)
      if(!pair.axisBiped&&bb.parent&&spiderBootQ.has(bb.parent))
        pair.axisBiped=limbAxis(bb.parent,spiderBootP,spiderBootQ,boneSet)
      if(!pair.axisGame||!pair.axisBiped)
        throw Error('swing bridge: missing rest axis '+cn+'/'+bn)
      pair.M=new T.Quaternion().setFromUnitVectors(pair.axisGame,pair.axisBiped)
      pair.K=gq.clone().invert().multiply(pair.M.clone().invert()).multiply(bq)
    }
    return pair
  })
  // Turn and place workspaces, reused every frame.
  const shadowQ=new Map(),spiderQ=new Map(),shadowP=new Map()
  const qTarget=new T.Quaternion(),qCorr=new T.Quaternion(),qLocal=new T.Quaternion()
  const gDir=new T.Vector3(),bCur=new T.Vector3()
  const place=new T.Vector3(),invBip001=new T.Quaternion()
  const hipLive=new T.Vector3()
  const pelvisPair=pairs.find(p=>p.bb===spiderBy.get('Bip001_Pelvis'))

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
    // The shadow's joint worlds, in its solver frame — the aimed limbs read
    // their limb directions here, the hips their place.
    for(const b of bones)chainOf(b,shadowRoots,shadowQ,shadowP)
    hipLive.copy(shadowP.get(hipJoint)??hipLive)
    // The spider's, from what the mixer wrote this frame (or the bind), in
    // its Bip001 frame.
    for(const b of spider.nodes)chainOf(b,spiderRoots,spiderQ)
    for(const pair of pairs){
      const {sb,bb}=pair
      if(pair.aim){
        // The limb: aim the Biped bone's own limb axis at the game joint's,
        // in world terms, blended over what the mixer wrote.
        gDir.copy(pair.axisGame).applyQuaternion(shadowQ.get(sb)).normalize()
        bCur.copy(pair.axisBiped).applyQuaternion(spiderQ.get(bb)).normalize()
        if(gDir.lengthSq()>1e-10&&bCur.lengthSq()>1e-10){
          qCorr.setFromUnitVectors(bCur,gDir)
          qTarget.copy(qCorr).multiply(spiderQ.get(bb))
          const qParentWorld=pair.parent?spiderQ.get(spiderBy.get(pair.parent))
            :new T.Quaternion()
          qLocal.copy(qParentWorld).invert().multiply(qTarget)
          if(isFinite(qLocal.x+qLocal.y+qLocal.z+qLocal.w)){
            bb.quaternion.slerp(qLocal,weight)
            spiderQ.set(bb,qParentWorld.clone().multiply(bb.quaternion))
          }else if(typeof window!=='undefined'&&!window.__aimBad){
            window.__aimBad=pair.bb.name
          }
        }
      }else{
        // The torso: the game joint's turn, conjugated into the Biped
        // bone's rest-frame axes, blended over what the mixer wrote.
        qTarget.copy(pair.M).multiply(sb.quaternion).multiply(pair.K)
        bb.quaternion.slerp(qTarget,weight)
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
          stature=Math.abs(bip001.position.y)/hipAnchor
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
