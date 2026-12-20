// The recorded poses (poses.js) put onto a person's own rig. A recorded
// frame is where a few of the rig's joints were; from those, each bone gets
// a turn and a place, so the person's own mesh can be skinned to the frame.
//
// The hips, the chest and the head are turned whole, by two directions
// each: across (thigh to thigh, shoulder to shoulder) and along (up the
// spine, up the head). The hips keep the first exactly, as the thighs
// hang from them; the chest and the head the second, as the neck and the
// crown do. The spine between, the neck, the arms, the hands,
// the legs and the feet are swung the short way from where their parent
// carries them to where the frame points them. Every other bone (fingers,
// face, the bones that only twist) keeps its place on its parent. The
// hips sit where they were recorded, scaled by the person's legs.
import {Matrix4,Quaternion,Vector3} from 'three'

// The recorded joints carry the source rig's names (player/crowd poses.js).
// A rig built on another skeleton answers through these aliases, looked up
// only when the recorded name is not a bone of its own, so the poses
// recorded on the game's original rig drive a different figure whole.
const ALIAS={
  hip:'Bip001_Pelvis',spine_02:'Bip001_Spine1',spine_03:'Bip001_Spine2',
  neck:'Bip001_Neck',head:'Bip001_Head',
  upperarm_l:'Bip001_L_UpperArm',lowerarm_l:'Bip001_L_Forearm',hand_l:'Bip001_L_Hand',
  middle_01_l:'Bip001_L_Finger2',
  upperarm_r:'Bip001_R_UpperArm',lowerarm_r:'Bip001_R_Forearm',hand_r:'Bip001_R_Hand',
  middle_01_r:'Bip001_R_Finger2',
  upperleg_l:'Bip001_L_Thigh',lowerleg_l:'Bip001_L_Calf',foot_l:'Bip001_L_Foot',ball_l:'Bip001_L_Toe0',
  upperleg_r:'Bip001_R_Thigh',lowerleg_r:'Bip001_R_Calf',foot_r:'Bip001_R_Foot',ball_r:'Bip001_R_Toe0',
}
// The other way: the recorded name a rig's own bone answers to, so the
// swing and frame rules — looked up by the bone's name — fire on it.
const CANON=Object.fromEntries(Object.entries(ALIAS).map(([k,v])=>[v,k]))

// A bone swung to point at this joint.
const aimed={spine_02:'spine_03',neck:'head'}
for(const s of ['_l','_r'])Object.assign(aimed,{['upperarm'+s]:'lowerarm'+s,['lowerarm'+s]:'hand'+s,['hand'+s]:'middle_01'+s,
  ['upperleg'+s]:'lowerleg'+s,['lowerleg'+s]:'foot'+s,['foot'+s]:'ball'+s})
// A bone turned whole: along from one joint to another, across from one to
// another, and whether along is the one kept exactly.
const framed={hip:['hip','spine_02','upperleg_r','upperleg_l',false],spine_03:['spine_03','neck','upperarm_r','upperarm_l',true],
  head:['head','head_end','upperarm_r','upperarm_l',true]}
const legs=[['upperleg_l','lowerleg_l','foot_l'],['upperleg_r','lowerleg_r','foot_r']]

// The joints of a frame as the other hand would hold them: left for right,
// across the figure's middle.
export function mirrored(joints,names,frame,out,to){
  const J=names.length
  for(let k=0;k<J;k++){
    const n=names[k]
    const m=names.indexOf(n.endsWith('_l')?n.slice(0,-2)+'_r':n.endsWith('_r')?n.slice(0,-2)+'_l':n)
    out[(to*J+k)*3]=-joints[(frame*J+m)*3]
    out[(to*J+k)*3+1]=joints[(frame*J+m)*3+1]
    out[(to*J+k)*3+2]=joints[(frame*J+m)*3+2]
  }
}

const x=new Vector3(),y=new Vector3(),z=new Vector3(),basis=new Matrix4()
// The turn of a frame with `across` as its x and `along` as its y: one of
// them exactly (`upright`: along), the other as near as that allows.
// False when the two do not make a frame.
function turnOf(across,along,upright,into){
  if(across.lengthSq()<1e-10||along.lengthSq()<1e-10)return false
  if(upright){
    y.copy(along).normalize()
    x.copy(across).addScaledVector(y,-across.dot(y))
    if(x.lengthSq()<1e-10)return false
    x.normalize()
  }else{
    x.copy(across).normalize()
    y.copy(along).addScaledVector(x,-along.dot(x))
    if(y.lengthSq()<1e-10)return false
    y.normalize()
  }
  z.crossVectors(x,y)
  into.setFromRotationMatrix(basis.makeBasis(x,y,z))
  return true
}

// What a rig needs to be posed: `bones` by name, `parents` as places in
// `bones`, `rest` each bone at rest in the character's own frame (+Y up,
// facing +Z, feet at the origin), and `inverses` each bone's inverse as
// the mesh was bound. `names` are the recorded joints. `base`, where given,
// is each bone's rest matrix from the mesh to its own frame directly — a
// rig whose bind already sits in the character's frame passes its skin's
// inverses, since `rest × inverses` would collapse to identity.
export function fit({bones,parents,rest,inverses,base=null},names){
  const n=bones.length
  const at=rest.map(m=>new Vector3().setFromMatrixPosition(m))
  const place=name=>{
    const i=bones.findIndex(b=>b.name===name)
    if(i>=0)return i
    const alias=ALIAS[name]
    return alias?bones.findIndex(b=>b.name===alias):-1
  }
  // Where a recorded end sits at rest: its bone's place, or, for a head_end
  // the rig has no bone for, the neck-to-head line carried past the head.
  const spot=name=>{
    const i=place(name)
    if(i>=0)return at[i]
    if(name==='head_end'&&place('head')>=0&&place('neck')>=0){
      const d=new Vector3().subVectors(at[place('head')],at[place('neck')])
      return new Vector3().copy(at[place('head')]).addScaledVector(d,1.2)
    }
    return null
  }
  const has=name=>spot(name)!==null
  const joint=name=>names.indexOf(name)
  // Parents before their children.
  const order=[],placed=new Uint8Array(n)
  const visit=i=>{if(placed[i])return;placed[i]=1;if(parents[i]>=0)visit(parents[i]);order.push(i)}
  for(let i=0;i<n;i++)visit(i)
  const rules=bones.map((b,i)=>{
    // The recorded name this bone answers to (its own, or through the
    // aliases), so the rules fire on a rig built on another skeleton.
    const own=CANON[b.name]??b.name
    const aim=aimed[own],frame=framed[own]
    if(aim&&place(aim)>=0&&joint(aim)>=0&&place(own)>=0&&joint(own)>=0){
      return {kind:1,from:joint(own),to:joint(aim),dir:new Vector3().subVectors(at[place(aim)],at[i]).normalize()}
    }
    if(frame){
      const ends=frame.slice(0,4),upright=frame[4]
      if(ends.every(k=>has(k)&&joint(k)>=0)){
        const spots=ends.map(spot),back=new Quaternion()
        if(turnOf(new Vector3().subVectors(spots[3],spots[2]),new Vector3().subVectors(spots[1],spots[0]),upright,back)){
          return {kind:2,joints:ends.map(joint),upright,back:back.invert()}
        }
      }
    }
    return {kind:0}
  })
  // Each bone's matrix at rest, mesh to character: `rest × inverses` where
  // the two frames differ (the recorded rig's), or the skin's own inverses
  // where the bind already sits in the character's frame.
  const baseM=base??rest.map((m,i)=>new Matrix4().multiplyMatrices(m,inverses[i]))
  let leg=0
  for(const [a,b,c] of legs){
    const [i,j,k]=[a,b,c].map(place)
    if(i<0||j<0||k<0){leg=0;break}
    leg+=(at[i].distanceTo(at[j])+at[j].distanceTo(at[k]))/2
  }
  return {n,order,parents,at,rules,base:baseM,hip:place('hip'),hipJoint:joint('hip'),leg,
    legJoints:legs.map(l=>l.map(joint)),turns:bones.map(()=>new Quaternion()),spots:bones.map(()=>new Vector3())}
}

// How much larger than the recorded figure the person is, by their legs.
export function scaleOf(plan,joints,J,frames){
  if(!plan.leg||plan.legJoints.some(l=>l.some(k=>k<0)))return 1
  const d=(f,a,b)=>Math.hypot(joints[(f*J+a)*3]-joints[(f*J+b)*3],joints[(f*J+a)*3+1]-joints[(f*J+b)*3+1],joints[(f*J+a)*3+2]-joints[(f*J+b)*3+2])
  let sum=0
  for(let f=0;f<frames;f++)for(const [a,b,c] of plan.legJoints)sum+=(d(f,a,b)+d(f,b,c))/2
  return sum>0?plan.leg/(sum/frames):1
}

const a=new Vector3(),b=new Vector3(),from=new Vector3(),swing=new Quaternion(),matrix=new Matrix4(),one=new Vector3(1,1,1)
// Pose the rig as frame `f` of `joints` (frames x J x 3): each bone's turn
// from rest and its place, in plan.turns and plan.spots.
export function solve(plan,joints,J,f,scale=1){
  const {order,parents,at,rules,turns,spots}=plan
  const o=f*J*3
  const point=(k,into)=>into.set(joints[o+k*3],joints[o+k*3+1],joints[o+k*3+2])
  for(const i of order){
    const p=parents[i],rule=rules[i],turn=turns[i],spot=spots[i]
    if(p<0){turn.identity();spot.copy(at[i])}
    else{
      turn.copy(turns[p])
      spot.subVectors(at[i],at[p]).applyQuaternion(turns[p]).add(spots[p])
    }
    if(i===plan.hip&&plan.hipJoint>=0)point(plan.hipJoint,spot).multiplyScalar(scale)
    if(rule.kind===1){
      point(rule.to,a).sub(point(rule.from,b))
      if(a.lengthSq()>1e-10){
        from.copy(rule.dir).applyQuaternion(turn)
        turn.premultiply(swing.setFromUnitVectors(from,a.normalize()))
      }
    }else if(rule.kind===2){
      const [j0,j1,j2,j3]=rule.joints
      point(j3,a).sub(point(j2,b))
      point(j1,from).sub(point(j0,b))
      if(turnOf(a,from,rule.upright,swing))turn.copy(swing).multiply(rule.back)
    }
  }
}

// Every frame's bones as the mesh is skinned by them, in the character's
// frame: frames x bones x 12, each the top three rows of a matrix.
export function library(plan,joints,J,frames){
  const {n,at,base,turns,spots}=plan
  const out=new Float32Array(frames*n*12)
  const scale=scaleOf(plan,joints,J,frames)
  for(let f=0;f<frames;f++){
    solve(plan,joints,J,f,scale)
    for(let i=0;i<n;i++){
      // About the bone's place at rest, then to where it now is.
      a.copy(at[i]).applyQuaternion(turns[i])
      matrix.compose(b.subVectors(spots[i],a),turns[i],one).multiply(base[i])
      const e=matrix.elements,q=(f*n+i)*12
      for(let r=0;r<3;r++){out[q+r*4]=e[r];out[q+r*4+1]=e[4+r];out[q+r*4+2]=e[8+r];out[q+r*4+3]=e[12+r]}
    }
  }
  return out
}
