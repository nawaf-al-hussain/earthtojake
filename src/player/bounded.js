import * as T from 'three'
import { V } from './atelier.js'

const {min,max,sqrt,sin,cos,exp} = Math

// Keep the drawn figure inside the limits of the city (motion/limits.js).
//
// The solvers pose Rook for open ground. This runs after them, on the pose
// about to be drawn. Balls fitted to the shoes, shins, knees, hands, elbows,
// shoulders and head are tested against the solids around the body. A shoe
// or a hand that is out of bounds is put back, and the knee or the elbow
// bends to follow. A shoulder or the head moves the hips. A pose with
// nothing near it is left exactly as it was.
//
// Nothing here feeds back: restore() returns the solvers' own pose before
// they run again.

// Balls in metres from the joint, in the rig's bind pose: x out to her left,
// y up, z forward. Radii come from the finished mesh.
const SHOE = [
  ['ball',.045,-.084,.196,.01],['ball',-.045,-.084,.196,.01],['ball',0,-.05,.2,.018],
  ['ball',.05,-.084,.12,.01],['ball',-.05,-.084,.12,.01],
  ['foot',.035,-.084,-.05,.01],['foot',-.035,-.084,-.05,.01],['foot',0,-.02,-.03,.035]
]
const SHIN = [[0,.062],[.5,.062]]
const FOREARM = [[0,.055],[.5,.045]]
const CORE = [['head',0,.18,-.01,.14],['head',0,.21,-.09,.15],['spine_03',0,.02,-.01,.17],['hip',0,0,0,.15],
  ['upperarm_l',.01,0,0,.07],['upperarm_r',-.01,0,0,.07]]

const MOVED = 1e-5
const EASE = 16            // 1/s, how quickly a limb returns to its free pose
const LEAN = .34           // the most the hips give way
const FLUNG = .46          // and in the air, where a dive down a face leads with the head
// Ways to swing a knee or an elbow aside, in radians: near where it is, then
// anywhere. A leap across costs as much as JUMP metres of overlap.
const NEAR = [0,.1,-.1,.2,-.2,.32,-.32]
const FAR = [0,.3,-.3,.6,-.6,.9,-.9,1.25,-1.25,1.6,-1.6]
const JUMP = .05

export function bounded({table,root,feet,eyes}) {
  const {bones,bind} = table
  const id = name => bones.findIndex(b=>b.name===name)
  const at = name => V().setFromMatrixPosition(bind[id(name)])
  // A point given from one joint in the bind pose, carried by a bone.
  const socket = (bone,from,x,y,z,r) => ({bone:bones[id(bone)],r,offset:V(),
    point:at(from).add(V(x,y,z)).applyMatrix4(bind[id(bone)].clone().invert())})
  const limb = (names,tips,joints,mirror,bendsForward) => {
    const [a,b,c] = names.map(id)
    const p = names.map(at)
    return {upper:bones[a],lower:bones[b],end:bones[c],tips,joints,
      l1:p[0].distanceTo(p[1]),l2:p[1].distanceTo(p[2]),
      shift:V(),twist:0,sides:new Map(),mirror,bendsForward}
  }
  const legs = ['_l','_r'].map((k,i)=>limb(['upperleg'+k,'lowerleg'+k,'foot'+k],
    SHOE.map(([bone,x,y,z,r])=>socket(bone+k,'foot'+k,x,y,z,r)),SHIN,i?-1:1,1))
  const arms = ['_l','_r'].map((k,i)=>limb(['upperarm'+k,'lowerarm'+k,'hand'+k],[
    socket('hand'+k,'hand'+k,(i?-1:1)*.025,-.03,.025,.03),
    socket('middle_01'+k,'middle_01'+k,0,0,0,.016),
    socket('middle_03'+k,'middle_03'+k,(i?-1:1)*.004,-.014,.006,.009)
  ],FOREARM,i?-1:1,-1))
  const core = CORE.map(([name,x,y,z,r])=>({...socket(name,name,x,y,z,r),offset:V()}))
  const hip = bones[id('hip')]
  const coreSides = new Map(), lean = V()

  // Everything that may be changed, with the pose the solvers left there.
  const touched = [hip,...[...legs,...arms].flatMap(l=>[l.upper,l.lower,l.end])]
  const saved = touched.map(b=>({b,q:b.quaternion.clone()}))
  const hipAt = V(), feetAt = [V(),V()], eyesAt = V()
  let changed = false

  function restore() {
    if(!changed) return
    for(const {b,q} of saved) b.quaternion.copy(q)
    hip.position.copy(hipAt)
    feetAt.forEach((p,i)=>feet[i].copy(p))
    eyes.copy(eyesAt)
    changed = false
  }
  function save() {
    if(changed) return
    for(const {b,q} of saved) q.copy(b.quaternion)
    hipAt.copy(hip.position)
    feetAt.forEach((p,i)=>p.copy(feet[i]))
    eyesAt.copy(eyes)
    changed = true
  }

  const p = V(), before = V(), want = V(), trial = V()
  // Whether a set of balls, carried by `to`, is in bounds.
  function fits(limits,balls,to) {
    for(const {offset,r} of balls) if(limits.depth(p.copy(offset).add(to),r)>.0015) return false
    return true
  }
  // Put the balls carried by `to` back in bounds. They keep their places
  // relative to one another, so the shoe or the palm is not bent.
  function confine(limits,balls,to,sides,level) {
    let any = false
    for(let i=0;i<6;i++) {
      let moved = false
      for(const {offset,r} of balls) {
        before.copy(p.copy(offset).add(to))
        if(!limits.confine(p,r,sides)) continue
        p.sub(before)
        // The hips give way sideways, and up off a roof she rolls across.
        if(level) p.y = max(0,p.y)
        if(p.lengthSq()<1e-10) continue
        to.add(p)
        moved = any = true
      }
      if(!moved) break
    }
    if(!any) sides.clear()
    return any
  }
  // A limb goes back to its free pose gradually, and only through free space.
  function ease(limits,balls,origin,shift,held,keep) {
    if(keep>0 && shift.lengthSq()<held.lengthSq()) {
      trial.copy(shift).lerp(held,keep)
      if(trial.lengthSq()>MOVED**2 && fits(limits,balls,want.copy(origin).add(trial))) shift.copy(trial)
    }
    held.copy(shift)
  }

  const A = V(), B = V(), C = V(), A1 = V(), B1 = V(), C1 = V()
  const axis = V(), bend = V(), dir = V(), ball = V(), free = V(), next = V()
  const turn = new T.Quaternion(), world = new T.Quaternion(), parent = new T.Quaternion()
  const endWorld = new T.Quaternion()

  // Turn a bone in the world by the least rotation from one direction to another.
  function swing(bone,from,to) {
    turn.setFromUnitVectors(from.normalize(),to.normalize())
    bone.getWorldQuaternion(world).premultiply(turn)
    bone.parent.getWorldQuaternion(parent)
    bone.quaternion.copy(parent.invert()).multiply(world)
    bone.updateMatrixWorld(true)
  }

  function middle(limits,limb) {
    let bad = 0
    for(const [along,r] of limb.joints) bad += limits.depth(ball.copy(B1).lerp(C1,along),r)
    return bad
  }

  function place(limits,limb,given,planted,keep,forward,foot) {
    const {upper,lower,end,tips,shift} = limb
    A.setFromMatrixPosition(upper.matrixWorld)
    B.setFromMatrixPosition(lower.matrixWorld)
    C.setFromMatrixPosition(end.matrixWorld)
    for(const tip of tips) tip.offset.copy(tip.point).applyMatrix4(tip.bone.matrixWorld).sub(C)
    A1.copy(A)
    // The hips have already carried the limb along. A shoe on the ground
    // stays where it was planted.
    free.copy(C)
    if(planted) free.sub(given)
    C1.copy(free)
    confine(limits,tips,C1,limb.sides)
    next.copy(C1).sub(free)
    ease(limits,tips,free,next,shift,keep)
    C1.copy(free).add(next)

    // Within reach of the hip or the shoulder, then bend the joint between.
    const most = limb.l1+limb.l2-.003, least = .17
    axis.copy(C1).sub(A1)
    let d = axis.length()
    if(d>most || d<least) {
      d = min(most,max(least,d))
      axis.setLength(d)
      C1.copy(A1).add(axis)
    }
    const still = C1.distanceToSquared(C)<MOVED**2
    if(still) B1.copy(B)
    else {
      axis.normalize()
      // Keep the plane the solver chose for the knee.
      dir.copy(C).sub(A).normalize()
      bend.copy(B).sub(A)
      bend.addScaledVector(dir,-bend.dot(dir))
      if(bend.lengthSq()<4e-4) bend.copy(forward).multiplyScalar(limb.bendsForward)
      bend.applyQuaternion(turn.setFromUnitVectors(dir,axis))
      bend.addScaledVector(axis,-bend.dot(axis)).normalize()
      const along = (limb.l1**2-limb.l2**2+d*d)/(2*d)
      const out = sqrt(max(0,limb.l1**2-along*along))
      B1.copy(A1).addScaledVector(axis,along).addScaledVector(bend,out)
    }
    // The knee or the elbow itself: swing it about the line from end to
    // end until it is clear, by the smallest angle that does it.
    let bad = middle(limits,limb), angle = 0
    const target = limb.twist*keep
    if(bad>.002 || Math.abs(target)>.01) {
      axis.copy(C1).sub(A1).normalize()
      const along = B1.clone().sub(A1).dot(axis)
      const centre = A1.clone().addScaledVector(axis,along)
      const arm = B1.clone().sub(centre), across = axis.clone().cross(arm)
      const set = a=>{ B1.copy(centre).addScaledVector(arm,cos(a)).addScaledVector(across,sin(a)) }
      let best = Infinity
      const attempt = (a,price)=>{
        set(a)
        const miss = middle(limits,limb)
        const cost = miss+price+Math.abs(a)*.002+Math.abs(a-target)*.002
        if(cost<best) { best = cost; angle = a; bad = miss }
        return miss<.002
      }
      if(!attempt(target,0)) {
        for(const a of NEAR) attempt(target+a,0)
        if(bad>JUMP) for(const a of FAR) attempt(a,JUMP)
      }
      set(angle)
    }
    limb.twist = angle
    if(still && !angle) {
      if(foot) foot.add(given)
      return bad
    }
    save()
    if(foot) foot.add(C1).sub(C).add(given)
    end.getWorldQuaternion(endWorld)
    swing(upper,dir.copy(B).sub(A),bend.copy(B1).sub(A1))
    B.setFromMatrixPosition(lower.matrixWorld)
    C.setFromMatrixPosition(end.matrixWorld)
    swing(lower,dir.copy(C).sub(B),bend.copy(C1).sub(B))
    lower.getWorldQuaternion(parent)
    end.quaternion.copy(parent.invert()).multiply(endWorld)
    end.updateMatrixWorld(true)
    return bad
  }

  function apply(dt,reset,action,limits) {
    const keep = reset || !(dt>0) ? 0 : exp(-dt*EASE)
    if(reset) {
      lean.setScalar(0)
      for(const l of [...legs,...arms]) { l.shift.setScalar(0); l.twist = 0; l.sides.clear() }
      coreSides.clear()
    }
    if(!limits.solids.length) {
      lean.setScalar(0)
      for(const l of [...legs,...arms]) { l.shift.setScalar(0); l.twist = 0 }
      return
    }
    const forward = V(sin(root.rotation.y),0,cos(root.rotation.y))
    // The trunk first: shoulders and head lean past the cylinder at a sprint.
    for(const c of core) c.offset.copy(c.point).applyMatrix4(c.bone.matrixWorld)
    const give = V()
    confine(limits,core,give,coreSides,true)
    give.clampLength(0,action?.mode==='air' ? FLUNG : LEAN)
    ease(limits,core,V(),give,lean,keep)
    const planted = !action || action.mode==='ground' || action.mode==='land'
    if(give.lengthSq()>MOVED**2) {
      save()
      hip.parent.getWorldQuaternion(parent)
      hip.position.add(p.copy(give).applyQuaternion(parent.invert()))
      eyes.add(give)
      root.updateMatrixWorld(true)
    }
    legs.forEach((l,i)=>place(limits,l,give,planted,keep,forward,feet[i]))
    arms.forEach(l=>place(limits,l,give,false,keep,forward))
    if(changed) root.updateMatrixWorld(true)
  }
  return {apply,restore}
}
