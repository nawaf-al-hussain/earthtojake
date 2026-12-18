// The swing bridge: Spider-Man swings with the game's own procedural rig.
//
// The rig every Swingverse character moves with — movement() and acrobat()
// driving Carla's skeleton, the beats of performance.js answering the same
// action the motor (or the wire, for someone remote) sent — is posed here
// alongside Spider-Man on a shadow of that skeleton, and while a web holds
// him his own Biped bones are retargeted onto it: each game-rig joint's
// turn, carried to the Biped bone that answers it, corrected by the two
// rigs' rest frames so the pose survives the different bind layouts, and
// blended in with the state's own fade so no clip and no pose ever fight
// for a bone. The hips follow too — the swing's draw under tension lives in
// their place — scaled by the two rigs' statures and turned by the same
// correction. The clip layer owns him everywhere else; the bridge fades out
// through the release, so the hand-off to the air clips carries no snap.
//
// The shadow runs whether he is on the web or not (its own state must track
// the same action the clips read, or the entries would start from nowhere),
// which costs what any full character costs — the game's normal price for
// one.
import * as T from 'three'
import {movement} from '../movement.js'

// The game rig's joint names and the Biped bones that answer them, parents
// before children: the retarget walks in this order, each bone's parent
// already carrying its blended turn.
const ALIAS=[
  ['hip','Bip001_Pelvis'],['spine_01','Bip001_Spine'],['spine_02','Bip001_Spine1'],
  ['spine_03','Bip001_Spine2'],['neck','Bip001_Neck'],['head','Bip001_Head'],
  ['shoulder_l','Bip001_L_Clavicle'],['upperarm_l','Bip001_L_UpperArm'],
  ['lowerarm_l','Bip001_L_Forearm'],['hand_l','Bip001_L_Hand'],
  ['shoulder_r','Bip001_R_Clavicle'],['upperarm_r','Bip001_R_UpperArm'],
  ['lowerarm_r','Bip001_R_Forearm'],['hand_r','Bip001_R_Hand'],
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

// Rest worlds of a rig in its own root frame: the chain product of what
// each bone's bind decomposes to, parents first — the turns the correction
// reads.
function restWorlds(bones,bind){
  const q=new Map()
  // Skins list joints in any order: walk each chain recursively, parents first.
  const walk=b=>{
    if(q.has(b))return
    const m=new T.Matrix4().copy(bind[bones.indexOf(b)]).invert()
    const qq=new T.Quaternion(),pp=new T.Vector3(),s=new T.Vector3()
    m.decompose(pp,qq,s)
    const parent=b.parent&&bones.indexOf(b.parent)
    if(parent>=0){
      walk(bones[parent])
      q.set(b,q.get(bones[parent]).clone().multiply(qq))
    }else{
      q.set(b,qq)
    }
  }
  bones.forEach(walk)
  return {q}
}

// The chain product of a bone's current locals, up to (and excluding) its
// rig's root bone: its world turn and place in the rig's own root frame.
function chainOf(b,roots,qOut){
  const chain=[]
  let n=b
  while(n&&!roots.has(n)){chain.unshift(n);n=n.parent}
  const wq=new T.Quaternion()
  for(const link of chain)wq.multiply(link.quaternion)
  qOut.set(b,wq)
}

// The same, from the rig's transforms as they stand at boot (the Biped's
// non-joint nodes — the forearm its skin skips — have no bind of their own,
// and at boot they sit exactly at rest).
function restWorldsFromLocals(nodes){
  const q=new Map(),set=new Set(nodes)
  const walk=b=>{
    if(q.has(b))return
    const parent=b.parent&&set.has(b.parent)?b.parent:null
    if(parent)walk(parent)
    q.set(b,parent?q.get(parent).clone().multiply(b.quaternion):b.quaternion.clone())
  }
  nodes.forEach(walk)
  return {q}
}

// The bridge. `shadow` is the game character's {bones,bind}; `spider` the
// Biped's own node subtree (joints and the plain nodes between them alike);
// `root` the player root the spider's bones hang in.
export function swingBridge({shadow,uniforms,feet,eyes,root,spider}){
  const bones=cloneHierarchy(shadow.bones)
  const roots=new Set(shadow.bones.filter(b=>!shadow.bones.includes(b.parent)))
  const table={bones,bind:shadow.bind}
  // The shadow's own feet and eyes: the gait writes its ground contacts
  // here, not into the clip layer's.
  const ownFeet=[new T.Vector3(),new T.Vector3()],ownEyes=new T.Vector3()
  const shadowRoot=new T.Group()
  shadowRoot.name='swing shadow'
  shadowRoot.add(...bones.filter(b=>!b.parent))
  const animate=movement({table,root:shadowRoot,uniforms,feet:ownFeet,eyes:ownEyes})
  if(typeof window!=='undefined')window.__shadowJoints=Object.keys(table.rig?.joints??{})

  // Rest frames of both rigs, for the correction.
  const shadowRest=restWorlds(bones,shadow.bind)
  const spiderRest=restWorldsFromLocals(spider.nodes)
  const spiderBy=new Map(spider.nodes.map(b=>[b.name,b]))
  // Each pair's rest-frame correction: what turns the game rig's rest
  // orientation into the Biped bone's, applied after the pose's turn.
  const pairs=ALIAS.map(([cn,bn])=>{
    const sb=bones.find(b=>b.name===cn)
    const bb=spiderBy.get(bn)
    if(!sb||!bb)throw Error('swing bridge: missing bone '+cn+'/'+bn)
    return {sb,bb,delta:shadowRest.q.get(sb).clone().invert().multiply(spiderRest.q.get(bb)),
      pelvis:bn==='Bip001_Pelvis'}
  })
  const bip001=spiderBy.get('Bip001')
  // The chains run inside each rig's own root frame: the shadow's top bones
  // and the Biped's Bip001 are the anchors the walks stop at.
  const shadowRoots=new Set(bones.filter(b=>!b.parent||!shadow.bones.includes(b.parent)))
  // Turn and place workspaces, reused every frame.
  const shadowQ=new Map(),spiderQ=new Map()
  const qTarget=new T.Quaternion(),qLocal=new T.Quaternion()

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
    // The shadow's joint turns and places, in its own root frame.
    for(const b of bones)chainOf(b,shadowRoots,shadowQ)
    // The spider's, from what the mixer wrote this frame (or the bind).
    const spiderRoots=new Set([bip001])
    for(const b of spider.nodes)chainOf(b,spiderRoots,spiderQ)
    for(const {sb,bb,delta,parent,pelvis} of pairs){
      // The turn: the game joint's world turn, corrected, expressed in the
      // Biped parent's frame, blended over what the mixer wrote.
      qTarget.copy(shadowQ.get(sb)).multiply(delta)
      const qParentWorld=parent?spiderQ.get(spiderBy.get(parent)):new T.Quaternion()
      qLocal.copy(qParentWorld).invert().multiply(qTarget)
      bb.quaternion.slerp(qLocal,weight)
      spiderQ.set(bb,qParentWorld.clone().multiply(bb.quaternion))
    }
  }
  return {apply,
    dispose(){for(const b of bones)b.parent?.remove(b)}}
}
