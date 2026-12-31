// The swing reach layer: a two-bone IK that puts the grappling hand on the
// web line, solved in world space and written back as bone locals.
//
// No three.js import — the same plain-data math runs in the page and in the
// Node tests (the controller.js rule). Bones are duck-typed: whatever
// carries a writable {x,y,z,w} quaternion and a column-major
// matrixWorld.elements works, so the tests build fake hierarchies and still
// exercise the exact code the game runs.
//
// Coordinate frames (verified against the motor source, 2026-12-31):
//   - action.anchor is a WORLD-space point (hooks.pick clones the world
//     candidate; strand.hoist clones the hoist point) or null when detached.
//   - action.hand is -1 or +1 while a line is held, 0 when free. +1 is the
//     LEFT hand: strand.attach signs it from (course x axis).y — with the
//     body's forward on +Z, a +X anchor sits on the body's left — and both
//     the procedural rig (acrobat.js key(): side>0?'_l':'_r') and the web
//     spool (fiber.js: hand===(i?-1:1) over exits [hand_l, hand_r]) read it
//     the same way. Both sides are supported, symmetric.
//   - The motor carries NO phase field (the swing-math phase lives in the
//     separate motion/spidey system, which does not drive this player). The
//     arc's shape reaches the animation through velocity.y, action.age,
//     action.tension and the dive flag; controller.js owns that mapping.
//
// Update order (index.js): procedural pose -> dance -> clip blend -> THIS
// layer -> matrix refresh -> hair/hold/bounds -> the web spool's sockets.
// The layer runs after the clip blend so it corrects the final pose, and
// before the wrist sockets are read so the strand leaves the fist. It reads
// world transforms only after a fresh updateMatrixWorld, and every write is
// an absolute local derived from that same frame's pre-IK pose — nothing
// accumulates: the next frame's blend rewrites the driven bones from the
// procedural and mixer captures before this layer runs again.
//
// The solve: standard analytic two-bone IK. The elbow's bend side comes from
// the pose itself — the current elbow's offset from the reach axis, which
// the swing clip authors anatomically — so the elbow never flips sides while
// the clip keeps it off-axis; a straight-arm degenerate falls back to a
// world-down/outward hint, then to the previous frame's pole, and finally to
// a straight arm (which cannot flip). The wrist target is the grasp point on
// the line: the anchor when it sits within the arm's reach, else the point
// along the shoulder->anchor ray at 97% of that reach — the fist grips the
// line and the web continues from the fist to the anchor, as a real hand on
// a taut line does. Beyond that the arm extends along the line without
// invalid rotations: the solve clamps the target distance into the triangle
// inequality, so unreachable anchors never produce NaN or extreme turns.
//
// On top of the reach, a measured tension bias tips the chest toward the
// line (at most six degrees at full tension, split across the two upper
// spine bones, weighted by the same attachment ease) — the hang reads
// loaded without deforming the torso. It is a visual-only bias; the physics
// root is never touched, and at zero weight (dance windows included) nothing
// here writes a bone.
//
// Per-frame cost while attached: one extra updateMatrixWorld pass between
// the bias and the arm solve (the bias moves the chest the arm hangs from),
// one matrix decompose per involved bone and a handful of quaternion
// operations. Every scratch lives in the closure — no allocations in the
// step path. Detached, the step is a few float compares and returns.

// ---------------------------------------------------------------------------
// Plain-data math. Quaternions are {x,y,z,w}; vectors {x,y,z}. Three.js
// conventions: qmul(a,b) applies b first; a world-space rotation q
// premultiplies an existing world orientation, and a chain reads
// world = parentWorld * local.
// ---------------------------------------------------------------------------

const EPS=1e-8

export function vlen(v){return Math.sqrt(v.x*v.x+v.y*v.y+v.z*v.z)}
export function vsub(a,b,out){out.x=a.x-b.x;out.y=a.y-b.y;out.z=a.z-b.z;return out}
export function vdot(a,b){return a.x*b.x+a.y*b.y+a.z*b.z}
// Normalizes into `out`; returns null when the vector carries no direction,
// so every caller can bail instead of inventing a turn.
export function vnorm(a,out){
  const l=vlen(a)
  if(!(l>EPS)||!isFinite(l))return null
  out.x=a.x/l;out.y=a.y/l;out.z=a.z/l
  return out}

export function qmul(a,b,out){
  // Inputs snapshotted first: the scratch quats multiply themselves into
  // themselves several times below (q' = qF * qU * qU'), and a write must
  // never clobber a component the next line still reads.
  const ax=a.x,ay=a.y,az=a.z,aw=a.w
  const bx=b.x,by=b.y,bz=b.z,bw=b.w
  out.x=aw*bx+ax*bw+ay*bz-az*by
  out.y=aw*by-ax*bz+ay*bw+az*bx
  out.z=aw*bz+ax*by-ay*bx+az*bw
  out.w=aw*bw-ax*bx-ay*by-az*bz
  return out}
export function qinv(a,out){
  const d=a.x*a.x+a.y*a.y+a.z*a.z+a.w*a.w
  if(!(d>EPS)||!isFinite(d)){out.x=out.y=out.z=0;out.w=1;return out}
  out.x=-a.x/d;out.y=-a.y/d;out.z=-a.z/d;out.w=a.w/d
  return out}
export function qslerp(a,b,t,out){
  let dot=a.x*b.x+a.y*b.y+a.z*b.z+a.w*b.w
  let bx=b.x,by=b.y,bz=b.z,bw=b.w
  if(dot<0){dot=-dot;bx=-bx;by=-by;bz=-bz;bw=-bw}
  if(dot>.9995){
    out.x=a.x+(bx-a.x)*t;out.y=a.y+(by-a.y)*t
    out.z=a.z+(bz-a.z)*t;out.w=a.w+(bw-a.w)*t
  }else{
    const th=Math.acos(Math.min(1,Math.max(-1,dot)))
    const s=Math.sin(th),wa=Math.sin((1-t)*th)/s,wb=Math.sin(t*th)/s
    out.x=a.x*wa+bx*wb;out.y=a.y*wa+by*wb
    out.z=a.z*wa+bz*wb;out.w=a.w*wa+bw*wb
  }
  return out}
export function qaxisAngle(axis,angle,out){
  const h=angle*.5,s=Math.sin(h)
  out.x=axis.x*s;out.y=axis.y*s;out.z=axis.z*s;out.w=Math.cos(h)
  return out}
// Shortest arc from unit vector a to unit vector b (three.js
// fromUnitVectors, anti-parallel case included).
export function qfromUnitVectors(a,b,out){
  let r=a.x*b.x+a.y*b.y+a.z*b.z+1
  if(r<EPS){
    if(Math.abs(a.x)>Math.abs(a.z)){
      out.x=-a.y;out.y=a.x;out.z=0;out.w=0
    }else{
      out.x=0;out.y=-a.z;out.z=a.y;out.w=0
    }
  }else{
    out.x=a.y*b.z-a.z*b.y;out.y=a.z*b.x-a.x*b.z;out.z=a.x*b.y-a.y*b.x;out.w=r
  }
  const l=Math.sqrt(out.x*out.x+out.y*out.y+out.z*out.z+out.w*out.w)
  if(!(l>EPS)){out.x=out.y=out.z=0;out.w=1;return out}
  out.x/=l;out.y/=l;out.z/=l;out.w/=l
  return out}
// Rotates vector v by unit quaternion q into out (v' = q v q*).
export function qrotate(q,v,out){
  const ix=q.w*v.x+q.y*v.z-q.z*v.y
  const iy=q.w*v.y+q.z*v.x-q.x*v.z
  const iz=q.w*v.z+q.x*v.y-q.y*v.x
  const iw=-q.x*v.x-q.y*v.y-q.z*v.z
  out.x=ix*q.w+iw*-q.x+iy*-q.z-iz*-q.y
  out.y=iy*q.w+iw*-q.y+iz*-q.x-ix*-q.z
  out.z=iz*q.w+iw*-q.z+ix*-q.y-iy*-q.x
  return out}
// The world rotation carried by a column-major matrixWorld.elements, with
// the uniform scale the player root may hold (look.height) divided out —
// the same decomposition Matrix4.decompose does, reflection included.
export function quatFromMatrix(e,out){
  const sx=Math.sqrt(e[0]*e[0]+e[1]*e[1]+e[2]*e[2])
  const sy=Math.sqrt(e[4]*e[4]+e[5]*e[5]+e[6]*e[6])
  const sz=Math.sqrt(e[8]*e[8]+e[9]*e[9]+e[10]*e[10])
  if(!(sx>EPS&&sy>EPS&&sz>EPS)||!isFinite(sx+sy+sz)){
    out.x=out.y=out.z=0;out.w=1;return out}
  const det=e[0]*(e[5]*e[10]-e[6]*e[9])-e[4]*(e[1]*e[10]-e[2]*e[9])
    +e[8]*(e[1]*e[6]-e[2]*e[5])
  const invX=(det<0?-1:1)/sx
  const m11=e[0]*invX,m12=e[4]/sy,m13=e[8]/sz
  const m21=e[1]*invX,m22=e[5]/sy,m23=e[9]/sz
  const m31=e[2]*invX,m32=e[6]/sy,m33=e[10]/sz
  const tr=m11+m22+m33
  if(tr>0){
    const s=.5/Math.sqrt(tr+1)
    out.x=(m32-m23)*s;out.y=(m13-m31)*s;out.z=(m21-m12)*s;out.w=.25/s
  }else if(m11>m22&&m11>m33){
    const s=2*Math.sqrt(1+m11-m22-m33)
    out.x=.25*s;out.y=(m12+m21)/s;out.z=(m13+m31)/s;out.w=(m32-m23)/s
  }else if(m22>m33){
    const s=2*Math.sqrt(1+m22-m11-m33)
    out.x=(m12+m21)/s;out.y=.25*s;out.z=(m23+m32)/s;out.w=(m13-m31)/s
  }else{
    const s=2*Math.sqrt(1+m33-m11-m22)
    out.x=(m13+m31)/s;out.y=(m23+m32)/s;out.z=.25*s;out.w=(m21-m12)/s
  }
  return out}
export function worldPosOf(e,out){out.x=e[12];out.y=e[13];out.z=e[14];return out}

// ---------------------------------------------------------------------------
// The analytic two-bone solve. Everything in, everything out — pure, so the
// tests exercise it without a scene.
//
// input:
//   S,E,W          world positions: shoulder (upper-arm origin), elbow
//                  (forearm origin), wrist (hand origin)
//   a,b            the two segment lengths, measured from the same pose
//   target         desired wrist world position — defines the reach axis;
//                  the distance is clamped into the triangle inequality
//   pole           bend-side hint in world (null: straight arm along the axis)
//   upperWorld, foreWorld      current world quaternions
//   upperParentWorld           the upper bone's parent's world quaternion
//   upperLocal, foreLocal      current local quaternions (as the blend wrote
//                              them this frame)
// out: {upperLocal, foreLocal} — solved locals (quats mutated in place),
//      wrist — the achieved wrist world position
// returns false when the geometry is degenerate (no valid solve); the caller
// then leaves the pose exactly as the blend wrote it.
// ---------------------------------------------------------------------------
export function solveTwoBone(input,out){
  const {S,E,W,a,b,pole}=input
  if(!(a>EPS&&b>EPS)||!isFinite(a+b))return false
  // The reach axis and the clamped grasp distance: a target past the arm's
  // end stretches along the same ray instead of inventing an invalid turn.
  const dir=vnorm(vsub(input.target,S,out.to),out.dir)
  if(!dir)return false
  const raw=vlen(vsub(input.target,S,out.to2))
  if(!isFinite(raw)||!(raw>EPS))return false
  const c=Math.min(Math.max(raw,Math.abs(a-b)+1e-4),(a+b)*(1-1e-4))
  // The elbow's target: on the axis at d1 from the shoulder, pushed off it
  // by d2 along the projected pole.
  const d1=(a*a+c*c-b*b)/(2*c)
  if(!(d1>=0&&d1<=a))return false
  const d2=Math.sqrt(Math.max(0,a*a-d1*d1))
  const bend=out.bend
  let haveBend=false
  if(pole){
    const dot=vdot(pole,dir)
    bend.x=pole.x-dir.x*dot;bend.y=pole.y-dir.y*dot;bend.z=pole.z-dir.z*dot
    const l=vlen(bend)
    if(l>1e-4&&isFinite(l)){bend.x/=l;bend.y/=l;bend.z/=l;haveBend=true}
  }
  // The elbow sits at d1 along the axis and d2 off it: without a bend
  // direction the triangle does not close (|Tc-E1| misses b) and the wrist
  // drifts past the clamp. So when the geometry still needs a bend but no
  // pole survived the hints, any stable perpendicular carries it — the
  // elbow side then follows the last hint chain that worked, and a truly
  // straight arm (d2 ~ 0) needs none.
  if(!haveBend&&d2>1e-9){
    const ax=Math.abs(dir.x),ay=Math.abs(dir.y),az=Math.abs(dir.z)
    const ref=ax<=ay&&ax<=az?{x:1,y:0,z:0}:ay<=az?{x:0,y:1,z:0}:{x:0,y:0,z:1}
    const dot=vdot(ref,dir)
    bend.x=ref.x-dir.x*dot;bend.y=ref.y-dir.y*dot;bend.z=ref.z-dir.z*dot
    const l=vlen(bend)
    if(l>1e-9){bend.x/=l;bend.y/=l;bend.z/=l;haveBend=true}
  }
  const P=out.P
  P.x=S.x+dir.x*d1+(haveBend?bend.x*d2:0)
  P.y=S.y+dir.y*d1+(haveBend?bend.y*d2:0)
  P.z=S.z+dir.z*d1+(haveBend?bend.z*d2:0)
  const Tc=out.Tc
  Tc.x=S.x+dir.x*c;Tc.y=S.y+dir.y*c;Tc.z=S.z+dir.z*c
  // Upper arm: rotate its world orientation so the elbow lands on P.
  const seN=vnorm(vsub(E,S,out.seN),out.seN)
  const spN=vnorm(vsub(P,S,out.spN),out.spN)
  if(!seN||!spN)return false
  const qU=qfromUnitVectors(seN,spN,out.qU)
  // Forearm: after the upper turn, rotate so the wrist lands on Tc. The
  // wrist travels with the upper turn (rigid chain), then swings over.
  const upperWorldNow=qmul(input.upperParentWorld,input.upperLocal,
    out.upperWorldNow)
  qrotate(qU,vsub(E,S,out.ewRot),out.ewRot)
  const E1=out.E1
  E1.x=S.x+out.ewRot.x;E1.y=S.y+out.ewRot.y;E1.z=S.z+out.ewRot.z
  qrotate(qU,vsub(W,S,out.tmpV),out.tmpV)
  // The forearm's turn: from the rotated elbow-to-wrist offset (both
  // relative to the shoulder — qU*(W-E)) to the target seen from the
  // rotated elbow. Mixing the absolute E1 into a relative offset here was
  // the wrist's original one-frame miss; the offsets must share a frame.
  const w1N=vnorm(vsub(out.tmpV,out.ewRot,out.tmpV),out.w1N)
  if(!w1N)return false
  const teN=vnorm(vsub(Tc,E1,out.teN),out.teN)
  if(!teN)return false
  const qF=qfromUnitVectors(w1N,teN,out.qF)
  // World turns back into locals:
  //   upperLocal' = parentWorld^-1 * qU * upperWorld
  //   foreLocal'  = upperWorld'^-1 * qF * qU * upperWorld * foreLocal
  // (upperWorld' = qU * upperWorld; foreWorld' = qF * upperWorld')
  const upperWorldNew=qmul(qU,upperWorldNow,out.upperWorldNew)
  qinv(input.upperParentWorld,out.parentInv)
  qmul(out.parentInv,upperWorldNew,out.upperLocal)
  qinv(upperWorldNew,out.upperInv)
  qmul(qU,upperWorldNow,out.tmpB)
  qmul(out.qF,out.tmpB,out.tmpB)
  qmul(out.upperInv,out.tmpB,out.tmpA)
  qmul(out.tmpA,input.foreLocal,out.foreLocal)
  // The achieved wrist: the forearm's rigid length aimed at Tc from E1.
  const wrist=out.wrist
  wrist.x=E1.x+teN.x*b;wrist.y=E1.y+teN.y*b;wrist.z=E1.z+teN.z*b
  // NaN never reaches the skeleton: one bad component discards the solve.
  const u=out.upperLocal,f=out.foreLocal
  if(!isFinite(u.x+u.y+u.z+u.w+f.x+f.y+f.z+f.w+wrist.x+wrist.y+wrist.z))
    return false
  return true}

// ---------------------------------------------------------------------------
// The player-side layer. `chains` carries the two arms:
//   {left:{upper,fore,hand,spines:[spineA,spineB]}, right:{...}}
// where upper/fore/hand are the game-layout bones (upperarm_l, lowerarm_l,
// hand_l, ...) and spines the two upper back bones the tension bias may
// tip. A missing bone drops that arm: the layer answers wrote:false and the
// clip keeps the arm. The pack always has them, but nothing here assumes.
// ---------------------------------------------------------------------------
const EASE_IN=9,EASE_OUT=7        // per-second rates of the attachment ease
const GRASP=.97                   // grip short of a locked elbow, of the reach
const GRASP_MIN=.35               // keep a sensible hold even at a near line
const LEAN_MAX=Math.PI/30         // six degrees of chest tip at full tension
const BIAS_SPLIT=.6               // the first spine bone's share of the lean
const POLE_FALLBACK=.1            // off-axis fraction that still names a side

export function makeSwingIK(chains,rootRef){
  const scratch=()=>({to:{x:0,y:0,z:0},to2:{x:0,y:0,z:0},dir:{x:0,y:0,z:0},
    bend:{x:0,y:0,z:0},P:{x:0,y:0,z:0},Tc:{x:0,y:0,z:0},
    seN:{x:0,y:0,z:0},spN:{x:0,y:0,z:0},qU:{x:0,y:0,z:0,w:1},
    ewRot:{x:0,y:0,z:0},tmpV:{x:0,y:0,z:0},E1:{x:0,y:0,z:0},
    w1N:{x:0,y:0,z:0},teN:{x:0,y:0,z:0},qF:{x:0,y:0,z:0,w:1},
    upperWorldNow:{x:0,y:0,z:0,w:1},upperWorldNew:{x:0,y:0,z:0,w:1},
    parentInv:{x:0,y:0,z:0,w:1},tmpA:{x:0,y:0,z:0,w:1},tmpB:{x:0,y:0,z:0,w:1},
    upperInv:{x:0,y:0,z:0,w:1},
    upperLocal:{x:0,y:0,z:0,w:1},foreLocal:{x:0,y:0,z:0,w:1},
    wrist:{x:0,y:0,z:0},
    S:{x:0,y:0,z:0},E:{x:0,y:0,z:0},W:{x:0,y:0,z:0},
    grasp:{x:0,y:0,z:0},line:{x:0,y:0,z:0},v:{x:0,y:0,z:0},
    qw:{x:0,y:0,z:0,w:1},qw2:{x:0,y:0,z:0,w:1},qp:{x:0,y:0,z:0,w:1},
    preU:{x:0,y:0,z:0,w:1},preF:{x:0,y:0,z:0,w:1},
    mix:{x:0,y:0,z:0,w:1}})
  const down={x:0,y:-1,z:0}
  const arms={}
  for(const side of ['left','right']){
    const c=chains?.[side]
    arms[side]=c&&c.upper&&c.fore&&c.hand?
      {bones:c,w:0,s:scratch(),pole:null,
       spines:Array.isArray(c.spines)?c.spines.filter(Boolean).slice(0,2):[]}
      :null
  }
  // Bias scratch (world-frame math, shared by the two spine bones).
  const bw={parentQ:{x:0,y:0,z:0,w:1},parentInv:{x:0,y:0,z:0,w:1},
    tmpA:{x:0,y:0,z:0,w:1},tmpB:{x:0,y:0,z:0,w:1},q:{x:0,y:0,z:0,w:1},
    mix:{x:0,y:0,z:0,w:1},pre:{x:0,y:0,z:0,w:1},hip:{x:0,y:0,z:0},
    axis:{x:0,y:0,z:0}}
  const diag={weight:0,wrote:false,side:0,err:0,gap:0,target:null,reachable:false}

  // The elbow's bend side off the current pose: its offset from the reach
  // axis. Falls back to a world-down plus outward hint when the arm is
  // straight (no side to preserve), then to the previous frame's pole, and
  // finally to a straight arm.
  function poleFor(arm,S,E,target,side){
    const s=arm.s
    const axis=vnorm(vsub(target,S,s.v),s.dir)
    if(!axis)return null
    const off=vsub(E,S,s.line)
    const dot=vdot(off,axis)
    off.x-=axis.x*dot;off.y-=axis.y*dot;off.z-=axis.z*dot
    const l=vlen(off),ref=vlen(vsub(E,S,s.v))
    if(l>POLE_FALLBACK*Math.max(EPS,ref)&&isFinite(l)){
      arm.pole??={x:0,y:0,z:0}
      arm.pole.x=off.x/l;arm.pole.y=off.y/l;arm.pole.z=off.z/l
      return arm.pole
    }
    // Straight in the current pose: where would a natural elbow fall? Down
    // and outward — an overhead grip's elbow hangs off the line's side.
    const yaw=rootRef?.rotation?.y??0
    const outward=side>0
      ?{x:Math.cos(yaw),y:0,z:-Math.sin(yaw)}     // the body's left
      :{x:-Math.cos(yaw),y:0,z:Math.sin(yaw)}     // the body's right
    const hx=down.x*.85+outward.x*.55,hy=down.y*.85,hz=down.z*.85+outward.z*.55
    const dot2=hx*axis.x+hy*axis.y+hz*axis.z
    const px=hx-axis.x*dot2,py=hy-axis.y*dot2,pz=hz-axis.z*dot2
    const pl=Math.sqrt(px*px+py*py+pz*pz)
    if(pl>1e-4){
      arm.pole??={x:0,y:0,z:0}
      arm.pole.x=px/pl;arm.pole.y=py/pl;arm.pole.z=pz/pl
      return arm.pole
    }
    return arm.pole  // the axis defeats both hints: last frame's pole, or
  }                  // null for a straight arm (which cannot flip)

  function solveArm(arm,side,anchor){
    const {upper,fore,hand}=arm.bones,s=arm.s
    worldPosOf(upper.matrixWorld.elements,s.S)
    worldPosOf(fore.matrixWorld.elements,s.E)
    worldPosOf(hand.matrixWorld.elements,s.W)
    const a=vlen(vsub(s.E,s.S,s.v))
    const b=vlen(vsub(s.W,s.E,s.line))
    if(!(a>1e-5&&b>1e-5)||!isFinite(a+b))return false
    // The grasp point on the line: the anchor within reach, else the point
    // at 97% of the reach along the shoulder->anchor ray.
    const dist=vlen(vsub(anchor,s.S,s.v))
    if(!isFinite(dist)||!(dist>EPS))return false
    const line=vnorm(vsub(anchor,s.S,s.line),s.dir)
    if(!line)return false
    const reach=a+b
    const grasp=Math.min(Math.max(dist,GRASP_MIN*reach),GRASP*reach)
    const target=s.grasp
    target.x=s.S.x+line.x*grasp;target.y=s.S.y+line.y*grasp
    target.z=s.S.z+line.z*grasp
    diag.target={x:target.x,y:target.y,z:target.z}
    diag.reachable=dist<=reach*.999
    diag.gap=Math.max(0,dist-grasp)
    const pole=poleFor(arm,s.S,s.E,target,side)
    // The pre-IK locals, captured before anything writes (the blend's pose).
    const uq=upper.quaternion,fq=fore.quaternion
    s.preU.x=uq.x;s.preU.y=uq.y;s.preU.z=uq.z;s.preU.w=uq.w
    s.preF.x=fq.x;s.preF.y=fq.y;s.preF.z=fq.z;s.preF.w=fq.w
    quatFromMatrix(upper.matrixWorld.elements,s.qw)
    quatFromMatrix(fore.matrixWorld.elements,s.qw2)
    quatFromMatrix(upper.parent.matrixWorld.elements,s.qp)
    const ok=solveTwoBone({S:s.S,E:s.E,W:s.W,a,b,target,pole,
      upperWorld:s.qw,foreWorld:s.qw2,upperParentWorld:s.qp,
      upperLocal:s.preU,foreLocal:s.preF},s)
    if(!ok)return false
    // Blend by the attachment ease into the blend-written locals: absolute
    // writes every frame — no accumulation is possible.
    qslerp(s.preU,s.upperLocal,arm.w,s.mix)
    uq.set(s.mix.x,s.mix.y,s.mix.z,s.mix.w)
    qslerp(s.preF,s.foreLocal,arm.w,s.mix)
    fq.set(s.mix.x,s.mix.y,s.mix.z,s.mix.w)
    diag.err=Math.hypot(target.x-s.wrist.x,target.y-s.wrist.y,target.z-s.wrist.z)
    return true}

  // The step. `action` is the motor's view (anchor/hand/tension), `root`
  // the player root (yaw, updateMatrixWorld), `clipWeight` the clip blend's
  // eased weight, `dancing` the dance window. Returns the reused diagnostic:
  // {weight, wrote, side, err, gap, target, reachable}.
  function step({dt=0,action=null,clipWeight=1,dancing=false,reset=false,
    updateMatrixWorld=true}){
    diag.weight=0;diag.wrote=false;diag.side=0;diag.err=0;diag.gap=0
    diag.target=null;diag.reachable=false
    // The swing's source: the SpiderFuser arc reports itself on `action.web`
    // (the surface sync in motion/spidey/attach.js — the arc owns the root,
    // so the motor's own anchor field stays untouched there); the classic
    // motor reports on the action itself. The web wins when it is present.
    const web=action?.web
    const anchor=web?.anchor??action?.anchor
    const hand=(web?.hand??action?.hand)|0
    const attached=!!anchor&&(hand===1||hand===-1)&&!dancing&&clipWeight>.2
    if(reset)for(const side of ['left','right']){
      const arm=arms[side]
      if(arm){arm.w=0;arm.pole=null}
    }
    // Both weights ease every step: in on the catch (the active side), out
    // on the release — no anchor means no solve, and the arm hands back to
    // the clip through the same ease.
    for(const side of ['left','right']){
      const arm=arms[side]
      if(!arm)continue
      const target=attached&&((side==='left')===(hand>0))?1:0
      const rate=target>arm.w?EASE_IN:EASE_OUT
      if(dt>0)arm.w+=(target-arm.w)*(1-Math.exp(-rate*dt))
      else arm.w=target
      if(arm.w<1e-3&&target===0)arm.w=0
    }
    const w=Math.max(arms.left?.w??0,arms.right?.w??0)
    diag.weight=w
    if(!(w>1e-3))return diag
    if(updateMatrixWorld&&rootRef?.updateMatrixWorld)rootRef.updateMatrixWorld(true)
    // The tension bias: tip the chest toward the line. The axis is world —
    // up crossed into the line's horizontal heading — so the chest tips at
    // the line whatever the body's yaw, and never rolls for a line that
    // hangs straight overhead.
    let biasWrote=false
    const tension=Math.min(1,Math.max(0,web?.tension??action?.tension??0))
    const biasArm=arms.left&&arms.right
      ?(arms.left.w>=arms.right.w?arms.left:arms.right)
      :(arms.left||arms.right)
    if(biasArm&&biasArm.spines.length===2&&biasArm.w>1e-3&&tension>1e-3&&anchor){
      const e=biasArm.spines[0].parent?.matrixWorld?.elements
      if(e){
        worldPosOf(e,bw.hip)
        const dx=anchor.x-bw.hip.x,dz=anchor.z-bw.hip.z
        const flat=Math.hypot(dx,dz)
        if(flat>EPS&&isFinite(flat)){
          // Rotating about up x heading takes up toward the line; straight
          // overhead (no horizontal part) leaves the chest alone.
          bw.axis.x=dz/flat;bw.axis.y=0;bw.axis.z=-dx/flat
          qaxisAngle(bw.axis,LEAN_MAX*tension*biasArm.w,bw.q)
          for(let i=0;i<2;i++){
            const bone=biasArm.spines[i]
            const share=i===0?BIAS_SPLIT:1-BIAS_SPLIT
            // Capture the blend's spine locals BEFORE anything writes and
            // build the tipped target from the capture: a settled lean
            // writes the same pose every frame, so the bias cannot
            // accumulate — the same rule the arm solve follows.
            bw.pre.x=bone.quaternion.x;bw.pre.y=bone.quaternion.y
            bw.pre.z=bone.quaternion.z;bw.pre.w=bone.quaternion.w
            quatFromMatrix(bone.parent.matrixWorld.elements,bw.parentQ)
            qinv(bw.parentQ,bw.parentInv)
            // local' = parentWorld^-1 * qBias * parentWorld * local
            qmul(bw.parentQ,bw.pre,bw.tmpA)          // = current world turn
            qmul(bw.q,bw.tmpA,bw.tmpB)               // tipped world turn
            qmul(bw.parentInv,bw.tmpB,bw.tmpA)       // back into local
            qslerp(bw.pre,bw.tmpA,biasArm.w*share,bw.mix)
            bone.quaternion.set(bw.mix.x,bw.mix.y,bw.mix.z,bw.mix.w)
            biasWrote=true
          }
          if(biasWrote&&updateMatrixWorld&&rootRef?.updateMatrixWorld)
            rootRef.updateMatrixWorld(true)   // the chest moved; the arm's
        }                                     // reads must see it
      }
    }
    diag.wrote=biasWrote
    // The arm solve, on the side the motor holds. Nothing here runs without
    // an anchor: after a release the weights decay and the bones are the
    // clip's alone.
    if(attached){
      const arm=hand>0?arms.left:arms.right
      if(arm&&arm.w>1e-3&&solveArm(arm,hand,anchor))diag.wrote=true
    }
    return diag}
  return {step,
    get weight(){return Math.max(arms.left?.w??0,arms.right?.w??0)},
    weights:()=>({left:arms.left?.w??0,right:arms.right?.w??0}),
    diag}}
