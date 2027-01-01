// Stage 1.5 acceptance: the SpiderFuser arc's swing reported on the game's
// shared action surface (`action.web`), and the ground contact owned by the
// player (the sole-floor clamp). The sync is plain logic over a fake motor
// — the exact production code runs in Node; the controller and the reach
// layer run against the same fake rigs the other spider tests use, so the
// web source and the classic source are proven symmetric.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createSwingSync} from '../src/game/motion/spidey/attach.js'
import {spiderController} from '../src/player/spider/controller.js'
import {makeSwingIK} from '../src/player/spider/ik.js'

const TICK=1/60

// A fake motor: the fields the sync and the consumers read.
function fakeMotor(px=0,py=10,pz=0){
  return {position:{x:px,y:py,z:pz},
    velocity:{set(x,y,z){this.x=x;this.y=y;this.z=z},x:0,y:0,z:0},
    action:{mode:'air',age:0,hand:0,anchor:null,tension:0,velocity:{x:0,y:0,z:0}}}}
// A fake mode the way mode.js leaves it: attached with its web anchor and
// the last fixedStep event.
function fakeMode(anchor,attached=true,event=null){
  return {attached,web:{anchor},lastEvent:event}}

test('the sync reports the arc\u2019s swing on action.web while the arc holds the root',()=>{
  const motor=fakeMotor(0,10,0)
  const sync=createSwingSync(fakeMode({x:2,y:30,z:2}))
  // First tick: no travel known yet (the velocity guard needs two samples).
  sync(motor,TICK)
  const web=motor.action.web
  assert.ok(web,'the swing rides the action')
  // No travel yet: the side reads off the body's own facing (+Z, yaw 0),
  // and the anchor at +X is across the body's port side (facing +Z, left
  // is +X) — 1, the same answer the strand's rule gives on the fallback
  // course. The report's first shape mirrored this sign; ik.js's own doc
  // (+1 is the LEFT hand from (course x axis).y) is the rule both sources
  // answer now.
  assert.equal(web.hand,1,'the port anchor answers 1 (the facing fallback)')
  assert.equal(motor.action.anchor,null,'the motor\u2019s own anchor stays untouched')
  assert.equal(motor.action.mode,'air','the motor\u2019s own mode stays untouched')
  // Second tick: the root travelled — the velocity rides it.
  motor.position.x=.5;motor.position.y=11;motor.position.z=0
  sync(motor,TICK)
  assert.ok(Math.abs(motor.action.web.tension-0)>=0,'the tension field is present')
  assert.ok(Math.hypot(motor.velocity.x,motor.velocity.y,motor.velocity.z)>1,
    `the motor\u2019s velocity follows the arc (${motor.velocity.x},${motor.velocity.y})`)
  // The side flips with the geometry: the anchor off the travel's side.
  const motor2=fakeMotor(0,10,0)
  const sync2=createSwingSync(fakeMode({x:2,y:30,z:-2}))
  sync2(motor2,TICK)
  motor2.position.x=.5
  sync2(motor2,TICK)
  // Anchor at -Z of a +X travel: the body's port side — the strand's own
  // expression on these numbers answers 1 too.
  assert.equal(motor2.action.web.hand,1,'the port anchor answers 1')
  const motor3=fakeMotor(0,10,0)
  const sync3=createSwingSync(fakeMode({x:2,y:30,z:2}))
  sync3(motor3,TICK)
  motor3.position.x=.5
  sync3(motor3,TICK)
  // Travelled +X now: the anchor at +Z is starboard (left is -Z) — -1,
  // and the strand's own expression on the same numbers agrees.
  assert.equal(motor3.action.web.hand,-1,'the starboard anchor answers -1')
  // The hand rule is the strand's, verbatim: the same numbers through
  // the classic attach's own expression answer the same side.
  const axis={x:2,z:2},course={x:1,z:0}
  const strandHand=axis.x*course.z-axis.z*course.x>0?1:-1
  assert.equal(strandHand,-1,'the strand answers starboard on these numbers')
  assert.equal(strandHand,motor3.action.web.hand,
    'the web report\u2019s side matches strand.attach\u2019s own rule')
})

test('a release clears the report and pays the arc\u2019s launch into the motor',()=>{
  const motor=fakeMotor(0,10,0)
  const mode=fakeMode({x:2,y:30,z:0})
  const sync=createSwingSync(mode)
  sync(motor,TICK)
  motor.position.x=.4;sync(motor,TICK)
  assert.ok(motor.action.web,'attached going in')
  // The mode released: FinalForce\u2019s launch, which the old glue dropped.
  mode.attached=false
  mode.web.anchor=null
  mode.lastEvent={event:'release',launch:{x:4,y:22,z:2}}
  sync(motor,TICK)
  assert.equal(motor.action.web,null,'the report goes on release')
  assert.equal(motor.velocity.y,22,'the launch rides the motor\u2019s velocity')
  assert.equal(motor.velocity.x,4,'the launch\u2019s forward rides too')
})

test('a wild per-tick travel never poisons the motor\u2019s velocity',()=>{
  const motor=fakeMotor(0,10,0)
  const sync=createSwingSync(fakeMode({x:2,y:30,z:0}))
  sync(motor,TICK)
  motor.position.x=500   // a teleport-class jump: not a velocity
  sync(motor,TICK)
  assert.ok(Math.hypot(motor.velocity.x,motor.velocity.y,motor.velocity.z)<130,
    'the velocity guard holds')
})

// --- the arc's facing rides the shared yaw ----------------------------------

// play.js paints the shared actor at motor.yaw every frame; the motor's own
// face() chases the arc's velocity through the backswing, so the body spun
// 180 deg at every return swing (measured: 5.05 -> 3.42 -> 0.66 -> 2.87
// through one ride). The sync eases yaw toward the swing event's facing —
// the same target the mode slerps its own GLB root by, at the same weight.
test('the sync eases the shared yaw toward the arc\u2019s facing, the short way round',()=>{
  const motor=fakeMotor(0,10,0)
  // The body parked facing +Z (yaw 0); the arc's facing points 195 deg
  // (x -0.26, z -0.97). The wrong way round sweeps +3.4 rad; the short
  // way is -2.88 — the ease must walk the short way.
  const targetYaw=Math.atan2(-0.26,-0.97)
  motor.yaw=0
  const mode=fakeMode({x:2,y:30,z:0})
  mode.state={moveBlend:1}
  mode.lastEvent={event:'swing',tension:.4,phase:0,facing:{x:-0.26,y:0,z:-0.97}}
  const sync=createSwingSync(mode)
  sync(motor,TICK)
  const first=motor.yaw
  assert.ok(first<0,'the yaw walks the short way (negative step)')
  assert.ok(first>-0.5,`the step is one ease, not a snap (${first})`)
  for(let i=0;i<240;i++)sync(motor,TICK)
  const err=Math.atan2(Math.sin(motor.yaw-targetYaw),Math.cos(motor.yaw-targetYaw))
  assert.ok(Math.abs(err)<.02,`the yaw converges on the facing (${motor.yaw.toFixed(3)})`)
})

test('a swing without a facing event leaves the yaw to the motor',()=>{
  const motor=fakeMotor(0,10,0)
  motor.yaw=2.5
  const mode=fakeMode({x:2,y:30,z:0})
  mode.lastEvent={event:'swing',tension:.4,phase:0,facing:null}
  const sync=createSwingSync(mode)
  sync(motor,TICK)
  assert.equal(motor.yaw,2.5,'no facing, no ease')
})

// --- the water ends the swing ------------------------------------------------

// The arc dragged the swimmer through the sea at the arc's own speed (the
// motor's swim held the root at the surface while the arc kept pulling), and
// a cast offered from the water re-attached a swimmer to a pier rim 3 m up.
// The hook force-releases on immersion and withholds the cast while it
// lasts; the swim's own entry (the plunge and the drag) absorbs the speed.
import {createWebHook} from '../src/game/motion/spidey/attach.js'

function fakeCamera(){
  const e=new Float64Array(16)
  e[0]=1;e[5]=1;e[10]=1;e[15]=1
  return {matrixWorld:{elements:e}}}

function hookRig(){
  const calls={search:0,steps:[]}
  const mode={attached:false,web:{anchor:null},lastEvent:null,
    geo:{query:()=>[],top:()=>0},
    state:{moveBlend:1},
    fixedStep(dt,ctx){calls.steps.push({forceRelease:!!ctx.forceRelease,
      webPoint:ctx.webPoint||null});
      if(!this.attached&&ctx.webPoint){this.attached=true;
        this.web.anchor=ctx.webPoint;return{event:'attach'}}
      if(this.attached&&ctx.forceRelease){this.attached=false;
        this.web.anchor=null;return{event:'release',launch:{x:3,y:9,z:0}}}
      return this.attached?{event:'swing',tension:.3,phase:0,
        facing:{x:0,y:0,z:1}}:{event:'idle'}}}
  const motor={position:{x:0,y:0,z:0},velocity:{x:0,y:0,z:0},yaw:0,
    action:{mode:'air',water:null,immersion:0},street:null,runSpeed:0}
  const search=()=>{calls.search++;
    return {anchor:{x:0,y:12,z:-10},ground:0,heightAbove:12}}
  return {mode,motor,search,calls,hook:createWebHook(mode,search),camera:fakeCamera()}}

const WET={water:-22.2,immersion:.7}

test('the web releases the tick the body is under the surface',()=>{
  const r=hookRig()
  r.hook({grip:true},TICK,0,r.camera,r.motor)
  assert.ok(r.mode.attached,'the cast attaches on dry land')
  r.motor.action.water=WET.water;r.motor.action.immersion=WET.immersion
  r.hook({grip:true},TICK,1/60,r.camera,r.motor)
  assert.ok(!r.mode.attached,'the swing is over in the water')
  assert.equal(r.calls.steps.at(-1).forceRelease,true,'the release is forced')
})

test('no cast is offered from the water; the swim\u2019s jump pays the exit',()=>{
  const r=hookRig()
  r.motor.action.water=WET.water;r.motor.action.immersion=WET.immersion
  const input=r.hook({grip:true,jump:false},TICK,0,r.camera,r.motor)
  assert.equal(r.calls.search,0,'the search never ran from the swim')
  assert.ok(!r.mode.attached,'the mode stays idle in the water')
  assert.equal(input.grip,false,'the motor\u2019s grip stays stripped')
  assert.equal(input.jump,false,'the jump input passes for the swim\u2019s own exit')
  // A wet dock (over water, immersion 0) is dry ground for the web:
  r.motor.action.immersion=0
  r.hook({grip:true},TICK,1/60,r.camera,r.motor)
  assert.equal(r.calls.search,1,'standing over water still casts')
})

// --- the controller reads the web report ------------------------------------

test('a web-only swing plays the catch, the loop, and hands back on release',()=>{
  const c=spiderController({pose:false})
  const web={anchor:{x:2,y:30,z:0},hand:1,tension:.3,phase:0}
  const aloft=(vy)=>({mode:'air',move:null,age:.4,velocity:{x:6,y:vy,z:0},
    dive:false,paused:false,web})
  let d=c.update(TICK,aloft(-2),6)
  assert.equal(d.state,'swingStart','the catch opens from the web report alone')
  for(let i=0;i<50;i++)c.update(TICK,aloft(-2),6)
  d=c.update(TICK,aloft(6),6)
  assert.equal(d.state,'swing','the loop rides the web report')
  // The release: the report goes, the motor\u2019s air takes over — the quit
  // clip plays the way out.
  d=c.update(TICK,{...aloft(8),web:null},6)
  assert.equal(d.state,'swingQuit','the release plays the quit clip')
})

test('the web report outranks the motor\u2019s incidental ground state',()=>{
  // The neutral motor can land/swim mid-arc (its own state machine runs on
  // the shared root); the swing must not drop its clip for it.
  const c=spiderController({pose:false})
  const web={anchor:{x:2,y:30,z:0},hand:1,tension:.5,phase:0}
  let d=c.update(TICK,{mode:'ground',move:null,age:0,velocity:{x:5,y:0,z:0},
    dive:false,paused:false,web},5)
  assert.equal(d.state,'swingStart','a grounded motor tick mid-arc still swings')
  for(let i=0;i<40;i++)c.update(TICK,{mode:'ground',move:null,age:.2,
    velocity:{x:5,y:0,z:0},dive:false,paused:false,web},5)
  d=c.update(TICK,{mode:'ground',move:null,age:.2,velocity:{x:5,y:0,z:0},
    dive:false,paused:false,web},5)
  assert.equal(d.state,'swing','the loop holds through the motor\u2019s ground state')
})

// --- the reach layer reads the web source ------------------------------------

// The same fake rig the swing-ik tests build (the arm chains under a root).
function bone(name,parent,offset){
  return {name,parent,position:{...offset},
    quaternion:{x:0,y:0,z:0,w:1,
      set(x,y,z,w){this.x=x;this.y=y;this.z=z;this.w=w}},
    matrixWorld:{elements:new Float64Array(16)},children:[]}}
function quatToElements(q,px=0,py=0,pz=0){
  const {x,y,z,w}=q
  const e=new Float64Array(16)
  e[0]=1-2*(y*y+z*z);e[1]=2*(x*y+z*w);e[2]=2*(x*z-y*w)
  e[4]=2*(x*y-z*w);e[5]=1-2*(x*x+z*z);e[6]=2*(y*z+x*w)
  e[8]=2*(x*z+y*w);e[9]=2*(y*z-x*w);e[10]=1-2*(x*x+y*y)
  e[12]=px;e[13]=py;e[14]=pz;e[15]=1
  return e}
function fullRig(){
  const spineParent=bone('spine_01',null,{x:0,y:1.05,z:0})
  const spineA=bone('spine_02',spineParent,{x:0,y:.14,z:0})
  const spineB=bone('spine_03',spineA,{x:0,y:.15,z:0})
  const upper=bone('upperarm_l',spineB,{x:.12,y:.22,z:.02})
  const fore=bone('lowerarm_l',upper,{x:0,y:-.3,z:0})
  const hand=bone('hand_l',fore,{x:0,y:-.28,z:0})
  spineParent.children=[spineA];spineA.children=[spineB]
  spineB.children=[upper];upper.children=[fore];fore.children=[hand]
  const root={rotation:{y:0},position:{x:0,y:0,z:0}}
  root.updateMatrixWorld=()=>{
    const el=quatToElements({x:0,y:0,z:0,w:1},0,0,0)
    const walk=(bn,parentEl)=>{
      const local=quatToElements(bn.quaternion,bn.position.x,bn.position.y,bn.position.z)
      bn.matrixWorld.elements=el.map(()=>0)
      bn.matrixWorld.elements=mulElements(parentEl,local)
      for(const child of bn.children)walk(child,bn.matrixWorld.elements)}
    const mulElements=(a,b)=>{
      const o=new Float64Array(16)
      for(let c=0;c<4;c++)for(let r=0;r<4;r++){
        let sum=0
        for(let k=0;k<4;k++)sum+=a[k*4+r]*b[c*4+k]
        o[c*4+r]=sum}
      return o}
    walk(spineParent,el)}
  root.updateMatrixWorld()
  return {root,spines:[spineA,spineB],upper,fore,hand,
    posOf:bn=>({x:bn.matrixWorld.elements[12],
      y:bn.matrixWorld.elements[13],z:bn.matrixWorld.elements[14]})}}

test('the reach layer holds the hand on the web report\u2019s anchor',()=>{
  const r=fullRig()
  const ik=makeSwingIK({left:{upper:r.upper,fore:r.fore,hand:r.hand,spines:r.spines}},r.root)
  const shoulder=r.posOf(r.upper)
  const anchor={x:shoulder.x+.3,y:shoulder.y+3,z:shoulder.z}
  const webAction={mode:'air',move:null,age:.4,velocity:{x:6,y:0,z:0},
    dive:false,paused:false,
    web:{anchor,hand:1,tension:0,phase:0}}
  let diag=null
  for(let i=0;i<90;i++){
    diag=ik.step({dt:TICK,action:webAction,clipWeight:1})
    r.root.updateMatrixWorld()
  }
  assert.ok(diag.weight>.95,`the weight eases in (${diag.weight})`)
  assert.ok(diag.wrote,'the layer writes on the web report')
  const wrist=r.posOf(r.hand)
  const s=shoulder
  const d={x:anchor.x-s.x,y:anchor.y-s.y,z:anchor.z-s.z}
  const dist=Math.hypot(d.x,d.y,d.z),reach=.58
  const g=Math.min(Math.max(dist,reach*.35),reach*.97)
  const grasp={x:s.x+d.x/dist*g,y:s.y+d.y/dist*g,z:s.z+d.z/dist*g}
  const err=Math.hypot(wrist.x-grasp.x,wrist.y-grasp.y,wrist.z-grasp.z)
  assert.ok(err<.01,`the wrist lands on the web\u2019s grasp point (${err.toFixed(4)})`)
})

// --- source contracts: the consumers read the web report first ---------------

test('the web spool and the wire read the web report first',()=>{
  const fiber=readFileSync(new URL('../src/game/fiber.js', import.meta.url),'utf8')
  assert(/web\?\.anchor\?\?action\.anchor/.test(fiber),
    'the spool\u2019s line rides the web report\u2019s anchor when present')
  assert(/web\?\.hand\?\?action\.hand/.test(fiber),
    'the spool\u2019s side rides the web report\u2019s hand')
  const play=readFileSync(new URL('../src/game/play.js', import.meta.url),'utf8')
  assert(/motor\.action\.web/.test(play)&&/web\?'swing'/.test(play),
    'the wire carries the swing to remote players')
})

test('the player clamps the sole to the plane only while grounded',()=>{
  const src=readFileSync(new URL('../src/player/spider/index.js', import.meta.url),'utf8')
  assert(/action\.mode==='ground'\|\|action\.mode==='land'/.test(src),
    'the clamp gates on the grounded modes')
  assert(/&&!dancing\)/.test(src.replace(/.*sole clamp/s,'')),
    'the dance window keeps its own feet')
  // The penetration is the sole in the ROOT's frame: the motor stands the
  // root on whatever surface holds it — street, rooftop, dock — so the
  // root-relative sole Y IS the depth under that surface's plane. The old
  // shape subtracted the root's WORLD y off an already root-frame read and
  // lifted a rooftop landing's hips by the roof's own height (measured: the
  // hip rode 65 m of local lift on a 65 m roof; the body floated a full
  // roof above the shingles). Both halves are pinned: the soleToRoot
  // conversion exists, and the double-subtraction never comes back.
  assert(/soleToRoot/.test(src)&&/applyMatrix4\(soleToRoot\)/.test(src),
    'the sole is converted from the mesh\u2019s frame to the root\u2019s frame')
  assert(/const depth=soleDepth\(\)/.test(src),
    'the lift is the measured penetration of the skinned sole in root space')
  assert(!/soleDepth\(\)-root\.position\.y/.test(src),
    'the world-y double-subtraction stays dead')
  assert(/hipBone\.position\.y-=depth/.test(src),
    'the lift rides the hip bone\u2019s local position')
  assert(/footSet/.test(src)&&/soleBand=foot\.slice\(0,600\)/.test(src),
    'the contact band is the shoes only')
  // The probe reports the same root-frame penetration and the world sole
  // beside it — the old shape read a mesh-local Y as a world Y.
  assert(/sole:\[\+soleDepth\(\)\.toFixed\(3\),\+\(soleDepth\(\)\+r\.y\)/.test(src),
    'the probe reports the root-frame penetration and the world sole')

  // The bake measures the contact but never reaches into the tracks: the
  // runtime owns it.
  const bake=readFileSync(new URL('../scripts/spider-native.mjs', import.meta.url),'utf8')
  assert(!/hipPos\[i\*3\+1\]\+=soleOffset/.test(bake),
    'the bake must not offset the hip tracks (the runtime owns the contact)')
})
