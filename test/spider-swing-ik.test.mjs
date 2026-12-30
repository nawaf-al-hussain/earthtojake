// The swing reach layer's acceptance tests: the IK math, the attachment
// lifecycle, the coordination with the clip layer, and the release. The
// factory runs against fake bones — plain objects carrying the same fields
// the page's THREE.Bone does (a writable {x,y,z,w} quaternion with .set,
// a column-major matrixWorld.elements, a parent chain) — so the exact
// production code is exercised, hierarchy conventions included: every
// reach assertion below forward-poses the skeleton from the locals the
// layer wrote and measures where the wrist actually landed.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {makeSwingIK,solveTwoBone,qmul,qinv,qrotate,
  quatFromMatrix,qfromUnitVectors,vnorm,vdot} from '../src/player/spider/ik.js'
import {spiderController} from '../src/player/spider/controller.js'

const TICK=1/60
const qlen=q=>Math.sqrt(q.x*q.x+q.y*q.y+q.z*q.z+q.w*q.w)

// --- plain-data math --------------------------------------------------------

// A rotation matrix built the way three.js composes one, column-major.
function quatToElements(q,px=0,py=0,pz=0,scale=1){
  const {x,y,z,w}=q
  const R=[
    1-2*(y*y+z*z), 2*(x*y+z*w), 2*(x*z-y*w),   // column 0 (rows 0..2)
    2*(x*y-z*w),   1-2*(x*x+z*z), 2*(y*z+x*w), // column 1
    2*(x*z+y*w),   2*(y*z-x*w), 1-2*(x*x+y*y)] // column 2
  const e=new Float64Array(16)
  for(let c=0;c<3;c++){
    e[c*4]=R[c*3]*scale;e[c*4+1]=R[c*3+1]*scale;e[c*4+2]=R[c*3+2]*scale
  }
  e[12]=px;e[13]=py;e[14]=pz;e[15]=1
  return e}
const mulElements=(a,b)=>{ // a*b, column-major 4x4
  const o=new Float64Array(16)
  for(let c=0;c<4;c++)for(let r=0;r<4;r++){
    let s=0
    for(let k=0;k<4;k++)s+=a[k*4+r]*b[c*4+k]
    o[c*4+r]=s}
  return o}

test('quatFromMatrix reads back the rotation a matrix carries, scale aside',()=>{
  for(const q of [
    {x:0,y:0,z:0,w:1},
    {x:0,y:Math.SQRT1_2,z:0,w:Math.SQRT1_2},          // 90° about Y
    {x:.5,y:-.5,z:.5,w:.5},                            // a general turn
    {x:0,y:0,z:1,w:0}]){                               // 180° about Z
    for(const s of [1,2.35]){                          // look.height's uniform scale
      const e=quatToElements(q,1,2,3,s)
      const out={x:0,y:0,z:0,w:0}
      quatFromMatrix(e,out)
      for(const k of ['x','y','z','w'])
        assert.ok(Math.abs(out[k]-q[k])<1e-12,`component ${k} of ${JSON.stringify(q)} @${s}`)
    }
  }
})

test('qmul, qinv and qfromUnitVectors hold the three.js conventions',()=>{
  const a={x:0,y:Math.SQRT1_2,z:0,w:Math.SQRT1_2}  // +90° about Y: +Z->+X, +X->-Z
  const b={x:0,y:0,z:Math.SQRT1_2,w:Math.SQRT1_2}  // +90° about Z: +X->+Y, +Z stays
  // qmul(a,b) applies b first, then a: +Z -> (b) +Z -> (a) +X.
  const v=qrotate(qmul(a,b,{x:0,y:0,z:0,w:0}),{x:0,y:0,z:1},{x:0,y:0,z:0})
  for(const [k,want] of [['x',1],['y',0],['z',0]])
    assert.ok(Math.abs(v[k]-want)<1e-12,`chain +Z lands on +X (${k})`)
  // Aliasing: multiplying a scratch quat into itself must be exact.
  const q={x:.1,y:.2,z:.03,w:Math.sqrt(1-.1*.1-.2*.2-.03*.03)}
  const once=qmul(q,q,{x:0,y:0,z:0,w:0})
  const scratch={...q}
  qmul(scratch,scratch,scratch)
  for(const k of ['x','y','z','w'])
    assert.ok(Math.abs(scratch[k]-once[k])<1e-15,`aliased qmul ${k}`)
  const inv=qinv(qmul(a,b,{x:0,y:0,z:0,w:0}),{x:0,y:0,z:0,w:0})
  const back=qmul(inv,qmul(a,b,{x:0,y:0,z:0,w:0}),{x:0,y:0,z:0,w:0})
  for(const k of ['x','y','z','w'])
    assert.ok(Math.abs(back[k]-(k==='w'?1:0))<1e-12,`inverse ${k}`)
  // The shortest arc: straight up to straight down is a 180° turn, finite.
  const flip=qfromUnitVectors({x:0,y:1,z:0},{x:0,y:-1,z:0},{x:0,y:0,z:0,w:1})
  assert.ok(Math.abs(qlen(flip)-1)<1e-12,'anti-parallel arc stays a unit quaternion')
  // And a tiny turn between near-parallel directions stays tiny.
  const small=qfromUnitVectors(
    vnorm({x:.3,y:-1,z:.05},{x:0,y:0,z:0}),
    vnorm({x:.29,y:-1,z:.049},{x:0,y:0,z:0}),{x:0,y:0,z:0,w:1})
  assert.ok(Math.abs(qlen(small)-1)<1e-12&&small.w>.9999,
    'near-parallel directions give a near-identity turn')
})

// --- the two-bone solve, against a forward-posed skeleton -------------------

function freshOut(){
  return {upperLocal:{x:0,y:0,z:0,w:1},foreLocal:{x:0,y:0,z:0,w:1},
    to:{x:0,y:0,z:0},to2:{x:0,y:0,z:0},dir:{x:0,y:0,z:0},bend:{x:0,y:0,z:0},
    P:{x:0,y:0,z:0},Tc:{x:0,y:0,z:0},seN:{x:0,y:0,z:0},spN:{x:0,y:0,z:0},
    qU:{x:0,y:0,z:0,w:1},ewRot:{x:0,y:0,z:0},tmpV:{x:0,y:0,z:0},
    E1:{x:0,y:0,z:0},w1N:{x:0,y:0,z:0},teN:{x:0,y:0,z:0},qF:{x:0,y:0,z:0,w:1},
    upperWorldNow:{x:0,y:0,z:0,w:1},upperWorldNew:{x:0,y:0,z:0,w:1},
    parentInv:{x:0,y:0,z:0,w:1},tmpA:{x:0,y:0,z:0,w:1},tmpB:{x:0,y:0,z:0,w:1},
    upperInv:{x:0,y:0,z:0,w:1},wrist:{x:0,y:0,z:0}}}

// Forward-poses the solved locals (identity parent worlds) and answers the
// wrist world position: the ground truth every reach assertion measures.
function composeWrist(out,S,E,b){
  const upperW=out.upperLocal
  const foreW=qmul(upperW,out.foreLocal,{x:0,y:0,z:0,w:0})
  const elbow=qrotate(upperW,{x:E.x-S.x,y:E.y-S.y,z:E.z-S.z},{x:0,y:0,z:0})
  const off=qrotate(foreW,{x:0,y:-b,z:0},{x:0,y:0,z:0})
  return {x:S.x+elbow.x+off.x,y:S.y+elbow.y+off.y,z:S.z+elbow.z+off.z}}

test('solveTwoBone lands the wrist on the target and bends toward the pole',()=>{
  const S={x:0,y:1.5,z:0},E={x:0,y:1.2,z:0},W={x:0,y:.92,z:0}
  const a=.3,b=.28
  // Within the arm's reach (0.58): the wrist must land on the target.
  const target={x:.14,y:1.95,z:.04}
  const pole=vnorm({x:0,y:-1,z:.2},{x:0,y:0,z:0})
  const out=freshOut()
  const ok=solveTwoBone({S,E,W,a,b,target,pole,
    upperWorld:{x:0,y:0,z:0,w:1},foreWorld:{x:0,y:0,z:0,w:1},
    upperParentWorld:{x:0,y:0,z:0,w:1},
    upperLocal:{x:0,y:0,z:0,w:1},foreLocal:{x:0,y:0,z:0,w:1}},out)
  assert.ok(ok,'the solve answers')
  for(const q of [out.upperLocal,out.foreLocal])
    assert.ok(Math.abs(qlen(q)-1)<1e-9,'the solved locals stay unit quaternions')
  const wrist=composeWrist(out,S,E,b)
  const err=Math.hypot(wrist.x-target.x,wrist.y-target.y,wrist.z-target.z)
  assert.ok(err<1e-6,`the wrist lands on the target (${err})`)
  // The elbow bent toward the pole: it sits on the pole's side of the
  // shoulder->target axis.
  const axis=vnorm({x:target.x-S.x,y:target.y-S.y,z:target.z-S.z},{x:0,y:0,z:0})
  const d={x:wrist.x-S.x,y:wrist.y-S.y,z:wrist.z-S.z}
  const along=vdot(d,axis)
  const perp={x:d.x-axis.x*along,y:d.y-axis.y*along,z:d.z-axis.z*along}
  assert.ok(vdot(perp,pole)>0,'the elbow falls on the pole side')
})

test('solveTwoBone stretches to an unreachable anchor without invalid turns',()=>{
  const S={x:0,y:1.5,z:0},E={x:0,y:1.2,z:0},W={x:0,y:.92,z:0}
  const a=.3,b=.28
  const target={x:0,y:40,z:0}   // metres past the arm's end
  const out=freshOut()
  const ok=solveTwoBone({S,E,W,a,b,target,pole:{x:0,y:-1,z:0},
    upperWorld:{x:0,y:0,z:0,w:1},foreWorld:{x:0,y:0,z:0,w:1},
    upperParentWorld:{x:0,y:0,z:0,w:1},
    upperLocal:{x:0,y:0,z:0,w:1},foreLocal:{x:0,y:0,z:0,w:1}},out)
  assert.ok(ok,'an unreachable target still solves')
  for(const q of [out.upperLocal,out.foreLocal]){
    assert.ok(Math.abs(qlen(q)-1)<1e-9,'the written locals stay unit quaternions')
    assert.ok([q.x,q.y,q.z,q.w].every(isFinite),'no NaN leaves the solve')
  }
  // The wrist ends ON the shoulder->anchor ray, at (or just under) the
  // arm's full reach.
  const w=out.wrist
  assert.ok(Math.abs(w.x)<1e-6&&Math.abs(w.z)<1e-6,`the wrist sits on the ray (${w.x},${w.z})`)
  const reach=Math.hypot(w.x-S.x,w.y-S.y,w.z-S.z)
  assert.ok(Math.abs(reach-(a+b)*(1-1e-4))<1e-6,`the arm extends to its end (${reach})`)
})

test('solveTwoBone refuses degenerate geometry and never writes NaN',()=>{
  const S={x:0,y:1.5,z:0},E={x:0,y:1.2,z:0},W={x:0,y:.92,z:0}
  const out=freshOut()
  assert.equal(solveTwoBone({S,E,W,a:.3,b:.28,target:{x:0,y:1.5,z:0},
    pole:null,upperWorld:{x:0,y:0,z:0,w:1},foreWorld:{x:0,y:0,z:0,w:1},
    upperParentWorld:{x:0,y:0,z:0,w:1},
    upperLocal:{x:0,y:0,z:0,w:1},foreLocal:{x:0,y:0,z:0,w:1}},out),false,
    'a target on the shoulder has no direction')
  const nan={x:NaN,y:2,z:0}
  assert.equal(solveTwoBone({S,E,W,a:.3,b:.28,target:nan,
    pole:null,upperWorld:{x:0,y:0,z:0,w:1},foreWorld:{x:0,y:0,z:0,w:1},
    upperParentWorld:{x:0,y:0,z:0,w:1},
    upperLocal:{x:0,y:0,z:0,w:1},foreLocal:{x:0,y:0,z:0,w:1}},out),false,
    'a NaN target is refused')
  for(const q of [out.upperLocal,out.foreLocal])
    assert.ok([q.x,q.y,q.z,q.w].every(isFinite),'no NaN was written')
})

// --- the layer, on the fake rig ---------------------------------------------

function bone(name,parent,offset){
  return {name,parent,position:{...offset},
    quaternion:{x:0,y:0,z:0,w:1,
      set(x,y,z,w){this.x=x;this.y=y;this.z=z;this.w=w}},
    matrixWorld:{elements:new Float64Array(16)},children:[]}}
// A full two-arm rig as the player carries it: spine chain, then the arm
// hanging off spine_03, all under a root group with the player's yaw and
// position. updateMatrixWorld recomposes every matrixWorld from scratch.
function fullRig(opts={}){
  const a=opts.a??.3,b=opts.b??.28
  const spineParent=bone('spine_01',null,{x:0,y:1.05,z:0})
  const spineA=bone('spine_02',spineParent,{x:0,y:.14,z:0})
  const spineB=bone('spine_03',spineA,{x:0,y:.15,z:0})
  const upper=bone('upperarm',spineB,{x:.12,y:.22,z:.02})
  const fore=bone('lowerarm',upper,{x:0,y:-a,z:0})
  const hand=bone('hand',fore,{x:0,y:-b,z:0})
  spineParent.children=[spineA];spineA.children=[spineB]
  spineB.children=[upper];upper.children=[fore];fore.children=[hand]
  const all=[spineParent,spineA,spineB,upper,fore,hand]
  const root={rotation:{y:opts.yaw??0},position:{x:opts.px??0,y:opts.py??0,z:opts.pz??0}}
  root.updateMatrixWorld=()=>{
    const q={x:0,y:Math.sin(root.rotation.y/2),z:0,w:Math.cos(root.rotation.y/2)}
    const el=quatToElements(q,root.position.x,root.position.y,root.position.z)
    const walk=(bn,parentEl)=>{
      const local=quatToElements(bn.quaternion,bn.position.x,bn.position.y,bn.position.z)
      bn.matrixWorld.elements=mulElements(parentEl,local)
      for(const child of bn.children)walk(child,bn.matrixWorld.elements)}
    for(const bn of all)if(!bn.parent||bn.parent===spineParent&&!all.includes(bn.parent))
      walk(bn,el)
    walk(spineParent,el)}
  root.updateMatrixWorld()
  return {root,spines:[spineA,spineB],upper,fore,hand,a,b,
    posOf:bn=>({x:bn.matrixWorld.elements[12],
      y:bn.matrixWorld.elements[13],z:bn.matrixWorld.elements[14]})}}
const chainsOf=r=>({left:{upper:r.upper,fore:r.fore,hand:r.hand,spines:r.spines},
  right:{upper:r.upper,fore:r.fore,hand:r.hand,spines:r.spines}})

// A swing action the way the motor carries it (world anchor, side, tension).
const swingAction=(anchor,hand=1,tension=0,extra={})=>({mode:'swing',move:null,
  anchor,hand,tension,dive:false,velocity:{x:6,y:2,z:0},paused:false,...extra})

// The grasp point the layer must hit, computed the way ik.js computes it:
// along the current shoulder->anchor ray, clamped into the hold band.
function graspOf(r,anchor){
  const s=r.posOf(r.upper)
  const d={x:anchor.x-s.x,y:anchor.y-s.y,z:anchor.z-s.z}
  const dist=Math.hypot(d.x,d.y,d.z)
  const reach=(r.a+r.b)
  const g=Math.min(Math.max(dist,reach*.35),reach*.97)
  return {x:s.x+d.x/dist*g,y:s.y+d.y/dist*g,z:s.z+d.z/dist*g}}

test('the layer eases the hand onto the line and holds it there',()=>{
  const r=fullRig()
  const ik=makeSwingIK(chainsOf(r),r.root)
  const shoulder0=r.posOf(r.upper)
  const anchor={x:shoulder0.x+.3,y:shoulder0.y+3,z:shoulder0.z}
  let diag=null
  for(let i=0;i<90;i++){
    diag=ik.step({dt:TICK,action:swingAction(anchor,1,0),clipWeight:1,root:r.root})
    r.root.updateMatrixWorld()
  }
  assert.ok(diag.weight>.95,`the weight eases in (${diag.weight})`)
  assert.ok(diag.wrote,'the layer writes while attached')
  const wrist=r.posOf(r.hand)
  const grasp=graspOf(r,anchor)
  const err=Math.hypot(wrist.x-grasp.x,wrist.y-grasp.y,wrist.z-grasp.z)
  assert.ok(err<.005,`the hand grips the line (${err}m off the grasp point)`)
  // The web continues from the fist toward the anchor: the wrist is short
  // of the anchor along the same line.
  assert.ok(diag.gap>0,`the fist sits short of the anchor (${diag.gap}m of line left)`)
  assert.equal(diag.reachable,false,'a three-metre anchor reads as unreachable')
})

test('both sides reach: the right hand answers hand=-1 symmetrically',()=>{
  for(const hand of [1,-1]){
    const r=fullRig({yaw:hand>0?0:2.1})
    const ik=makeSwingIK(chainsOf(r),r.root)
    const shoulder=r.posOf(r.upper)
    const anchor={x:shoulder.x+(hand>0?.5:-.5),y:shoulder.y+2.5,z:shoulder.z+.4}
    let diag=null
    for(let i=0;i<90;i++){
      diag=ik.step({dt:TICK,action:swingAction(anchor,hand,0),clipWeight:1})
      r.root.updateMatrixWorld()
    }
    assert.ok(diag.weight>.95,`side ${hand}: the weight eases in`)
    const wrist=r.posOf(r.hand)
    const grasp=graspOf(r,anchor)
    const err=Math.hypot(wrist.x-grasp.x,wrist.y-grasp.y,wrist.z-grasp.z)
    assert.ok(err<.005,`side ${hand}: the hand grips the line (${err}m)`)
  }
})

test('the reach holds while the root swings under the anchor',()=>{
  const r=fullRig()
  const ik=makeSwingIK(chainsOf(r),r.root)
  // The anchor stands in the world; the root turns and drifts beneath it —
  // the swing arc seen from the animation's side. The ease-in frames are
  // not measured: the claim is the settled reach, not the blend-in.
  const anchor={x:1.2,y:6.5,z:2.2}
  let worst=0
  for(let i=0;i<120;i++){
    r.root.rotation.y=i*.05
    r.root.position.x=Math.sin(i*.05)*.4
    r.root.updateMatrixWorld()
    ik.step({dt:TICK,action:swingAction(anchor,1,0),clipWeight:1})
    r.root.updateMatrixWorld()
    if(i<60)continue
    const grasp=graspOf(r,anchor)
    const w=r.posOf(r.hand)
    worst=Math.max(worst,Math.hypot(w.x-grasp.x,w.y-grasp.y,w.z-grasp.z))
  }
  assert.ok(worst<.005,`the hand rides the line through the whole arc (${worst}m worst)`)
})

test('the wrist target never overshoots the arm and the solve stays finite',()=>{
  const r=fullRig()
  const ik=makeSwingIK(chainsOf(r),r.root)
  const shoulder=r.posOf(r.upper)
  // Twelve metres up: far past the reach.
  const anchor={x:shoulder.x,y:shoulder.y+12,z:shoulder.z}
  for(let i=0;i<30;i++){
    const diag=ik.step({dt:TICK,action:swingAction(anchor,1,.9),clipWeight:1})
    assert.ok(diag.reachable===false,'twelve metres reads as unreachable')
    assert.ok(diag.err<1e-4,`the solver's own residual stays tiny (${diag.err})`)
    r.root.updateMatrixWorld()
    for(const bn of [r.upper,r.fore])
      assert.ok([bn.quaternion.x,bn.quaternion.y,bn.quaternion.z,bn.quaternion.w]
        .every(isFinite),'no NaN reaches the bones')
  }
  const w=r.posOf(r.hand)
  const reach=Math.hypot(w.x-shoulder.x,w.y-shoulder.y,w.z-shoulder.z)
  assert.ok(reach<=r.a+r.b+2e-3,`the arm extends, never over-stretches (${reach})`)
})

test('nothing accumulates: a settled attachment is bit-stable frame over frame',()=>{
  const r=fullRig()
  const ik=makeSwingIK(chainsOf(r),r.root)
  const shoulder=r.posOf(r.upper)
  const anchor={x:shoulder.x+.4,y:shoulder.y+2.2,z:shoulder.z+.3}
  for(let i=0;i<80;i++){ // settle the ease to 1
    ik.step({dt:TICK,action:swingAction(anchor,1,0),clipWeight:1})
    r.root.updateMatrixWorld()
  }
  const snap=b=>[b.quaternion.x,b.quaternion.y,b.quaternion.z,b.quaternion.w].join(',')
  const first=[snap(r.upper),snap(r.fore)].join('|')
  for(let i=0;i<60;i++){ // sixty identical frames
    ik.step({dt:TICK,action:swingAction(anchor,1,0),clipWeight:1})
    r.root.updateMatrixWorld()
    if(i<2)continue
    const again=[snap(r.upper),snap(r.fore)].join('|')
    assert.equal(again,first,'a settled attachment writes the same pose every frame')
  }
})

test('release hands the arm back: the weight decays and the bones follow the clip',()=>{
  const r=fullRig()
  const ik=makeSwingIK(chainsOf(r),r.root)
  const shoulder=r.posOf(r.upper)
  const anchor={x:shoulder.x+.4,y:shoulder.y+2.4,z:shoulder.z}
  for(let i=0;i<80;i++){
    ik.step({dt:TICK,action:swingAction(anchor,1,0),clipWeight:1})
    r.root.updateMatrixWorld()
  }
  assert.ok(ik.weight>.95,'attached at full weight')
  // Released: no anchor. The blend's pose (the fake writes a known
  // quaternion each frame to stand in for it) must survive untouched.
  const kx=.1,ky=.2,kz=.03,kw=Math.sqrt(1-kx*kx-ky*ky-kz*kz)
  let diag=null
  for(let i=0;i<90;i++){
    r.upper.quaternion.set(kx,ky,kz,kw)
    r.fore.quaternion.set(kx,ky,kz,kw)
    diag=ik.step({dt:TICK,action:{mode:'air',anchor:null,hand:0,tension:0,
      dive:false,velocity:{x:4,y:-3,z:0},paused:false},clipWeight:1})
    r.root.updateMatrixWorld()
  }
  assert.equal(diag.wrote,false,'nothing writes after the ease runs out')
  assert.equal(ik.weight,0,'the weight lands on zero')
  assert.ok(Math.abs(r.upper.quaternion.x-kx)<1e-12&&
    Math.abs(r.upper.quaternion.y-ky)<1e-12&&
    Math.abs(r.fore.quaternion.w-kw)<1e-12,
    'no attachment pose leaks into the clip pose')
})

test('the dance window and a thin clip layer both shut the reach off',()=>{
  const r=fullRig()
  const ik=makeSwingIK(chainsOf(r),r.root)
  const shoulder=r.posOf(r.upper)
  const anchor={x:shoulder.x,y:shoulder.y+3,z:shoulder.z}
  const before={x:r.upper.quaternion.x,w:r.upper.quaternion.w}
  // Dancing: no writes even with a live anchor.
  for(let i=0;i<10;i++){
    const diag=ik.step({dt:TICK,action:swingAction(anchor,1,1),clipWeight:1,
      dancing:true})
    assert.equal(diag.wrote,false,'the dance window holds the arms')
    assert.equal(diag.weight,0,'no attachment weight under the dance')
  }
  // A clip weight under the gate: the same.
  const diag=ik.step({dt:TICK,action:swingAction(anchor,1,1),clipWeight:.1})
  assert.equal(diag.wrote,false,'a thin clip layer holds the arms')
  assert.ok(Math.abs(r.upper.quaternion.x-before.x)<1e-12&&
    Math.abs(r.upper.quaternion.w-before.w)<1e-12,'the arms stand untouched')
})

test('a missing arm and a malformed motor read as no reach, not a crash',()=>{
  const r=fullRig()
  // One arm only; the other dropped.
  const ik=makeSwingIK({left:null,right:{upper:r.upper,fore:r.fore,hand:r.hand,
    spines:r.spines}},r.root)
  const shoulder=r.posOf(r.upper)
  let diag=null
  for(let i=0;i<60;i++){
    diag=ik.step({dt:TICK,action:swingAction({x:shoulder.x,y:shoulder.y+3,z:shoulder.z},
      -1,0),clipWeight:1})
    r.root.updateMatrixWorld()
  }
  assert.ok(diag.weight>.95,'the held side still reaches')
  // The LEFT is asked while only the right exists: no crash, no writes.
  const before={x:r.upper.quaternion.x,y:r.upper.quaternion.y}
  const diag2=ik.step({dt:TICK,action:swingAction({x:shoulder.x,y:shoulder.y+3,z:shoulder.z},
    1,0),clipWeight:1})
  assert.equal(diag2.wrote,false,'a missing arm writes nothing')
  // A NaN anchor, an out-of-family hand, a null action: all refuse cleanly.
  for(const bad of [swingAction({x:NaN,y:3,z:0},1,0),
    swingAction({x:1,y:3,z:0},7,0),swingAction({x:1,y:3,z:0},0,0),null]){
    const d=ik.step({dt:TICK,action:bad,clipWeight:1})
    assert.equal(d.wrote,false,'malformed input writes nothing')
  }
})

test('the tension bias tips the chest toward the line and backs out cleanly',()=>{
  const r=fullRig()
  const ik=makeSwingIK(chainsOf(r),r.root)
  const shoulder=r.posOf(r.upper)
  const anchor={x:shoulder.x+1.4,y:shoulder.y+2,z:shoulder.z+.6}
  // The game's clip blend rewrites the driven spine bones every frame
  // before this layer runs; the fake rig mirrors that with a fixed blend
  // pose, so the bias is a per-frame offset from the blend, never from its
  // own last write.
  const blendSpine=[{x:0,y:0,z:0,w:1},{x:0,y:.05,z:0,w:Math.sqrt(1-.0025)}]
  const snap=b=>[b.quaternion.x,b.quaternion.y,b.quaternion.z,b.quaternion.w].join(',')
  const poseBlend=()=>{
    r.spines.forEach((b,i)=>b.quaternion.set(blendSpine[i].x,blendSpine[i].y,
      blendSpine[i].z,blendSpine[i].w))}
  // No tension, no bias.
  for(let i=0;i<80;i++){
    poseBlend()
    ik.step({dt:TICK,action:swingAction(anchor,1,0),clipWeight:1})
    r.root.updateMatrixWorld()
  }
  const calm=[snap(r.spines[0]),snap(r.spines[1])].join('|')
  assert.equal(calm,blendSpine.map(q=>[q.x,q.y,q.z,q.w].join(',')).join('|'),
    'zero tension writes nothing')
  // Full tension: the spine locals move.
  for(let i=0;i<80;i++){
    poseBlend()
    ik.step({dt:TICK,action:swingAction(anchor,1,1),clipWeight:1})
    r.root.updateMatrixWorld()
  }
  const loaded=[snap(r.spines[0]),snap(r.spines[1])].join('|')
  assert.notEqual(loaded,calm,'tension moves the chest')
  // The lean is small — a measured bias, not a deformation — and settled:
  // repeated frames hold the same offset (no accumulation).
  const turns=loaded.split('|').map((s,i)=>{
    const p=s.split(',').map(Number),q=calm.split('|')[i].split(',').map(Number)
    return 2*Math.acos(Math.min(1,Math.abs(p[0]*q[0]+p[1]*q[1]+p[2]*q[2]+p[3]*q[3])))})
  assert.ok(turns.every(x=>x<.09),`each spine bone turns under 5.2 degrees (${turns})`)
  const settled=loaded
  for(let i=0;i<40;i++){
    poseBlend()
    ik.step({dt:TICK,action:swingAction(anchor,1,1),clipWeight:1})
    r.root.updateMatrixWorld()
  }
  // Bit-comparable up to the matrix decomposition's rounding: the settled
  // lean repeats to 1e-9 — against the frame-over-frame drift an
  // accumulating bias showed (whole radians), this is still exactness.
  const again=[snap(r.spines[0]),snap(r.spines[1])].join('|')
  const diff=settled.split('|').flatMap((s,i)=>s.split(',').map((v,j)=>
    Math.abs(+v-again.split('|')[i].split(',')[j]*1)))
  assert.ok(Math.max(...diff)<1e-9,
    `a settled lean repeats frame over frame (max delta ${Math.max(...diff)})`)
  // And it leaves: tension back to zero restores the blend pose exactly.
  for(let i=0;i<120;i++){
    poseBlend()
    ik.step({dt:TICK,action:swingAction(anchor,1,0),clipWeight:1})
    r.root.updateMatrixWorld()
  }
  const after=[snap(r.spines[0]),snap(r.spines[1])].join('|')
  assert.equal(after,calm,'no bias leaks once the line goes slack')
})

test('the arm solves against the post-bias chest',()=>{
  // The bias moves spine_03, the arm's parent — an arm solved against a
  // stale world would settle a metre-class distance short of the line once
  // the lean is in. Settle at full tension, then measure the reach.
  const r=fullRig()
  const ik=makeSwingIK(chainsOf(r),r.root)
  const shoulder0=r.posOf(r.upper)
  const anchor={x:shoulder0.x+1.2,y:shoulder0.y+2.4,z:shoulder0.z+.9}
  const diag=ik.step({dt:TICK,action:swingAction(anchor,1,1),clipWeight:1})
  assert.ok(diag.wrote,'the first frame writes')
  for(let i=0;i<90;i++){
    ik.step({dt:TICK,action:swingAction(anchor,1,1),clipWeight:1})
    r.root.updateMatrixWorld()
  }
  r.root.updateMatrixWorld()
  const w=r.posOf(r.hand)
  const grasp=graspOf(r,anchor)
  const err=Math.hypot(w.x-grasp.x,w.y-grasp.y,w.z-grasp.z)
  // The lean shifts the shoulder by up to ~4cm here; a solve against the
  // pre-bias chest misses by more than twice that.
  assert.ok(err<.02,`the hand holds the line under a tense lean (${err}m)`)
})

// --- the controller's swing mapping ------------------------------------------

const swing=(vy,extra={})=>({mode:'swing',move:null,velocity:{x:9,y:vy,z:0},
  dive:false,paused:false,...extra})

test('a steep descent folds head-down, the climb unfolds it, the band holds',()=>{
  const c=spiderController({available:new Set(['swing_start_basic','swing_basic_idle',
    'swing_basic_headdown','swing_quit']),pose:false})
  // Catch and settle.
  for(let i=0;i<40;i++)c.update(TICK,swing(0),9)
  assert.equal(c.state,'swing','the loop holds a calm arc')
  // Dive down the arc: the fold takes at once (the machine has stood long
  // enough; the dwell guards flips, not the first decision).
  let d=null
  for(let i=0;i<40;i++){d=c.update(TICK,swing(-12),9);if(d.state==='swingHead')break}
  assert.equal(d.state,'swingHead','a steep descent folds')
  // Inside the band (between exit -4 and enter -8.5): no flip either way.
  for(let i=0;i<120;i++)c.update(TICK,swing(-5.5),9)
  assert.equal(c.state,'swingHead','inside the band the fold stands')
  // Refold fresh — first climb back to the loop, then fold again so the
  // dwell clock actually restarts — and climb at once: the unfold must
  // wait out the dwell measured from that fold.
  for(let i=0;i<90;i++){d=c.update(TICK,swing(6),9);if(d.state==='swing')break}
  for(let i=0;i<90;i++){d=c.update(TICK,swing(-12),9);if(d.state==='swingHead')break}
  assert.equal(d.state,'swingHead','the descent folds again')
  let ticks=0
  for(let i=0;i<90;i++){d=c.update(TICK,swing(6),9);ticks++;if(d.state==='swing')break}
  assert.equal(d.state,'swing','the climb unfolds after the dwell')
  assert.ok(ticks>=Math.round(.45/TICK)-2,
    `the unfold waited the dwell from the fold (${ticks} ticks)`)
  // Noise at the thresholds cannot oscillate the clip within the dwell.
  // Refold first so the dwell clock is fresh, then hammer the threshold.
  for(let i=0;i<90;i++){const dd=c.update(TICK,swing(-12),9)
    if(dd.state==='swingHead')break}
  let flips=0,seen=c.state
  for(let i=0;i<60;i++){const dd=c.update(TICK,swing(i%2?-4.2:-8.2),9)
    if(dd.state!==seen){flips++;seen=dd.state}}
  assert.ok(flips<=1,`threshold noise cannot oscillate (${flips} flips in 1s)`)
})

test('a held dive folds at once; dropping it unfolds after the dwell',()=>{
  const c=spiderController({available:new Set(['swing_start_basic','swing_basic_idle',
    'swing_basic_headdown','swing_quit']),pose:false})
  for(let i=0;i<40;i++)c.update(TICK,swing(0),9)
  const d=c.update(TICK,swing(2,{dive:true}),9)
  assert.equal(d.state,'swingHead','an explicit dive folds immediately')
  // The flag drops: the fold stands out its dwell (an unfolded body mid-
  // dive tap would flicker), then the loop returns.
  for(let i=0;i<Math.round(.45/TICK);i++)
    assert.equal(c.update(TICK,swing(2,{dive:false}),9).state,'swingHead',
      'the fold stands its dwell')
  const back=c.update(TICK,swing(2,{dive:false}),9)
  assert.equal(back.state,'swing','the loop returns after the dwell')
})

test('a release leaves through the quit clip, a re-catch re-opens the start',()=>{
  const c=spiderController({available:new Set(['swing_start_basic','swing_basic_idle',
    'swing_basic_headdown','swing_quit','jump_from_idle_high']),pose:false})
  for(let i=0;i<50;i++)c.update(TICK,swing(3),9)
  assert.equal(c.state,'swing','swinging')
  // Released: the quit plays in the air.
  let d=null
  for(let i=0;i<10;i++){d=c.update(TICK,{mode:'air',move:null,dive:false,paused:false,
    velocity:{x:8,y:-4,z:0}},8)}
  assert.equal(d.state,'swingQuit','the release plays the way out')
  // Re-caught before the quit one-shot has finished: the catch walks.
  d=c.update(TICK,swing(4),9)
  assert.equal(d.state,'swingStart','a fresh catch re-opens from the start')
  assert.equal(d.clip,'swing_start_basic','the start clip is what plays')
})

// --- wiring guards (the suite's source-level checks) -------------------------

test('the reach layer sits between the clip blend and the wrist sockets',()=>{
  const src=readFileSync(new URL('../src/player/spider/index.js',import.meta.url),'utf8')
  const blend=src.indexOf('dr.restQ.slerp(dr.bone.quaternion,clipWeight)')
  const step=src.indexOf('swingIK?.step(')
  const wrists=src.indexOf('wrists[i].addScaledVector')
  assert.ok(blend>=0&&step>blend&&wrists>step,
    'order: blend -> reach -> sockets — the strand leaves the hand that holds it')
  // It rides only with the full bank, and both arms are built from the
  // game-layout bones the pack carries.
  assert(/if\(!full\)return null/.test(src),'the layer rides only the full bank')
  assert(/armOf\('l'\)/.test(src)&&/armOf\('r'\)/.test(src),
    'both arms are built — no side is hardcoded')
})

test('the layer never writes at zero weight and never touches the root',()=>{
  const src=readFileSync(new URL('../src/player/spider/ik.js',import.meta.url),'utf8')
  assert(/if\(!\(w>1e-3\)\)return diag/.test(src),
    'zero weight is an early return — no matrix work, no writes')
  // The physics root's transform is never written by the layer: position
  // and rotation appear on reads only.
  assert(!/rootRef\.position\.[xyz]\s*=/.test(src)&&
    !/rootRef\.rotation\.[xyz]\s*=/ .test(src),
    'the layer reads the root, never writes it')
})
