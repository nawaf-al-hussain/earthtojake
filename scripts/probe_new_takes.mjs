// Probe: measurements for the new takes — the plumb (eighth swing family),
// the swan (ninth), the swallow (tenth), the helix (eleventh), the sail
// (twelfth), the compass (thirteenth), and the two three-point landings —
// so the test bands come from the drawn rig, not from the pose tables. One
// pin per process (the pins are read at module init, and the modules cache),
// so:
//   node scripts/probe_new_takes.mjs --3pt .1
//   node scripts/probe_new_takes.mjs --3pt .9
//   node scripts/probe_new_takes.mjs --plumb
//   node scripts/probe_new_takes.mjs --swan
//   node scripts/probe_new_takes.mjs --swallow
//   node scripts/probe_new_takes.mjs --helix
//   node scripts/probe_new_takes.mjs --sail
//   node scripts/probe_new_takes.mjs --compass
const mode=process.argv[2]||''
const pin=process.argv[3]||'.5'

// The pins must exist before any src module loads: the test build's
// ?take/?vary switches are read once, at import time.
globalThis.__TEST__=true
globalThis.location={search:mode==='--plumb' ? '?take=7&vary=.75'
  : mode==='--swan' ? '?take=8&vary=.75'
  : mode==='--swallow' ? '?take=9&vary=.75'
  : mode==='--helix' ? '?take=10&vary=.75'
  : mode==='--sail' ? '?take=11&vary=.75'
  : mode==='--compass' ? '?take=12&vary=.75'
  : mode==='--kite' ? '?take=13&vary=.75'
  : mode.startsWith('--pin') ? `?take=${Number(mode.slice(5))}&vary=.75` : `?vary=${pin}`}
const {Bone,Group,Vector2,Vector3,Vector4}=await import('three')
const {movement}=await import('../src/player/movement.js')
const {tree}=await import('../src/crowd/rig-layout.js')

const names=Object.keys(tree)
const D=180/Math.PI

function rig(){
  const root=new Group(),frame=new Group()
  root.add(frame)
  const bones=names.map(name=>{const b=new Bone();b.name=name;return b})
  bones.forEach(b=>{
    const [parent,x,y,z]=tree[b.name]
    ;(parent?bones[names.indexOf(parent)]:frame).add(b)
    b.position.set(x,y,z)
  })
  root.updateMatrixWorld(true)
  const u=v=>({value:v})
  const uniforms={time:u(0),look:u(new Vector4()),motion:u(new Vector4()),recognition:u(new Vector3()),
    curlLag:u(new Vector3()),damp:u(new Vector2(-1e4,0))}
  const feet=[new Vector3(),new Vector3()],eyes=new Vector3(),
    table={bones,bind:bones.map(b=>b.matrixWorld.clone())}
  const animate=movement({table,root,uniforms,feet,eyes})
  return {animate,root,bones,feet}
}

const at=(bones,name)=>new Vector3().setFromMatrixPosition(bones.find(b=>b.name===name).matrixWorld)

function knee(bones,side){
  const thigh=at(bones,'upperleg'+side),k=at(bones,'lowerleg'+side),shin=at(bones,'foot'+side)
  const a=k.clone().sub(thigh).normalize(),b=shin.clone().sub(k).normalize()
  return Math.acos(Math.max(-1,Math.min(1,a.dot(b))))*D
}
function elbow(bones,side){
  const up=at(bones,'upperarm'+side),f=at(bones,'lowerarm'+side),h=at(bones,'hand'+side)
  const a=f.clone().sub(up).normalize(),b=h.clone().sub(f).normalize()
  return Math.acos(Math.max(-1,Math.min(1,a.dot(b))))*D
}
// The chest fold: the hip→head axis against straight up, in degrees.
function chestFromUp(bones){
  const hip=at(bones,'hip'),head=at(bones,'head')
  const a=head.clone().sub(hip).normalize()
  return Math.acos(Math.max(-1,Math.min(1,a.dot(new Vector3(0,1,0)))))*D
}
const spreadOf=bones=>at(bones,'foot_l').distanceTo(at(bones,'foot_r'))

if(mode==='--3pt' || mode==='--3ptB'){
  // Fall, then meet the roof hard and slow: impact 30, half a metre a
  // second along it — landingOf says 'three', and the stunt weight runs
  // full at that speed. The take comes from the seeded beat variation at
  // the touch tick: a plain fall draws .890 (the bow); a jump interleaved
  // before the fall leaves the variation at .048 (the thrown-back arm).
  const jumps=mode==='--3ptB'
  const {animate,root,bones,feet}=rig()
  const rows=[]
  // A: three ticks of fall, then the roof. B: a jump taken in between —
  // it spends the first seeded draw, so the landing's variation differs.
  const landAt=jumps?9:3
  const modeOf=f=>f<landAt ? (jumps&&f>=3&&f<6 ? 'jump' : 'air') : 'land'
  for(let f=0;f<40;f++){
    const t=f/60
    const mode2=modeOf(f)
    const air=mode2!=='land'
    const action={mode:mode2,age:t,dive:false,touchdown:air?Infinity:.2,
      clearance:air?60:0,velocity:air?new Vector3(0,mode2==='jump'?8:-12,0):new Vector3(0,0,0),impact:air?0:30,
      windup:false,move:null,moveAge:0,hand:0,anchor:null,tension:0,hoist:null,
      catchAge:Infinity,releaseQuality:0,releaseRise:0,runWall:null,wall:null,
      sample:null,grade:null,support:null,beam:null,gliding:false,trickGate:false,wetTouch:false}
    root.position.set(0,air?2-t*2:0,0);root.rotation.y=0
    animate(t,1/60,.5,f===0,action)
    root.updateMatrixWorld(true)
    rows.push({f,act:feet.act,minFootY:Math.min(feet[0].y,feet[1].y),hipY:at(bones,'hip').y,
      kneeL:knee(bones,'_l'),kneeR:knee(bones,'_r'),
      elbowL:elbow(bones,'_l'),elbowR:elbow(bones,'_r'),chest:chestFromUp(bones),
      handL:at(bones,'hand_l').distanceTo(at(bones,'hip')),handR:at(bones,'hand_r').distanceTo(at(bones,'hip')),
      finite:bones.every(b=>b.quaternion.toArray().concat(b.position.toArray()).every(Number.isFinite))})
  }
  console.log('--- scenario',mode,'(take',jumps?'0':'1',')')
  for(const r of rows.filter(r=>r.f%2===0&&r.f>=(jumps?9:3)))console.log(
    r.f,r.act||'-','hipY',r.hipY.toFixed(2),'footY',r.minFootY.toFixed(2),
    'elbows',r.elbowL.toFixed(0),r.elbowR.toFixed(0),
    'chest',r.chest.toFixed(0),'hands',r.handL.toFixed(2),r.handR.toFixed(2),'finite',r.finite)
  console.log('ALL FINITE',rows.every(r=>r.finite))
}else if(mode==='--plumb'){
  // Hold a swing, release, then a dive — all with the take pinned to 7.
  const anchor=new Vector3(0,16,-6)
  const {animate,root,bones}=rig()
  const rows=[]
  const base={dive:false,touchdown:Infinity,clearance:150,impact:0,windup:false,
    hand:1,anchor,tension:1.6,catchAge:Infinity,catchSpeed:70,hoist:null,holdDist:0,
    releaseQuality:0,releaseRise:0,runWall:null,wall:null,sample:null,grade:null,
    support:null,beam:null,water:null,gliding:false,trickGate:false,wetTouch:false,move:null,moveAge:0}
  for(let f=0;f<150;f++){
    const t=f/60
    const phase=f<72?'swing':f<86?'air':'dive'
    const action={...base,mode:phase==='swing'?'swing':'air',age:t,
      velocity:phase==='swing'?new Vector3(0,-2,14):phase==='air'?new Vector3(0,-6,16):new Vector3(0,-16,3),
      dive:phase==='dive',anchor:phase==='swing'?anchor:null,
      clearance:phase==='swing'?40:80,touchdown:Infinity}
    root.position.set(0,0,0);root.rotation.y=0
    animate(t,1/60,14,f===0,action)
    root.updateMatrixWorld(true)
    rows.push({f,phase,kneeL:knee(bones,'_l'),kneeR:knee(bones,'_r'),spread:spreadOf(bones),
      chest:chestFromUp(bones),
      finite:bones.every(b=>b.quaternion.toArray().concat(b.position.toArray()).every(Number.isFinite))})
  }
  for(const r of rows.filter(r=>r.f%4===0))console.log(
    r.f,r.phase,'knees',r.kneeL.toFixed(0),r.kneeR.toFixed(0),'spread',r.spread.toFixed(2),
    'chestFromUp',r.chest.toFixed(0),'finite',r.finite)
  const hold=rows.filter(r=>r.phase==='swing'&&r.f>30)
  console.log('HOLD: knees max',Math.max(...hold.map(r=>Math.max(r.kneeL,r.kneeR))).toFixed(1),
    'spread max',Math.max(...hold.map(r=>r.spread)).toFixed(2),
    'chest min',Math.min(...hold.map(r=>r.chest)).toFixed(0),'chest max',Math.max(...hold.map(r=>r.chest)).toFixed(0))
  console.log('ALL FINITE',rows.every(r=>r.finite))
}else if(mode==='--swan'){
  // Hold a swing, release, then a dive — all with the take pinned to 8.
  const anchor=new Vector3(0,16,-6)
  const {animate,root,bones}=rig()
  const rows=[]
  const base={dive:false,touchdown:Infinity,clearance:150,impact:0,windup:false,
    hand:1,anchor,tension:1.6,catchAge:Infinity,catchSpeed:70,hoist:null,holdDist:0,
    releaseQuality:0,releaseRise:0,runWall:null,wall:null,sample:null,grade:null,
    support:null,beam:null,water:null,gliding:false,trickGate:false,wetTouch:false,move:null,moveAge:0}
  for(let f=0;f<150;f++){
    const t=f/60
    const phase=f<72?'swing':f<86?'air':'dive'
    const action={...base,mode:phase==='swing'?'swing':'air',age:t,
      velocity:phase==='swing'?new Vector3(0,-2,14):phase==='air'?new Vector3(0,-6,16):new Vector3(0,-16,3),
      dive:phase==='dive',anchor:phase==='swing'?anchor:null,
      clearance:phase==='swing'?40:80,touchdown:Infinity}
    root.position.set(0,0,0);root.rotation.y=0
    animate(t,1/60,14,f===0,action)
    root.updateMatrixWorld(true)
    rows.push({f,phase,kneeL:knee(bones,'_l'),kneeR:knee(bones,'_r'),spread:spreadOf(bones),
      chest:chestFromUp(bones),elbowL:elbow(bones,'_l'),elbowR:elbow(bones,'_r'),
      finite:bones.every(b=>b.quaternion.toArray().concat(b.position.toArray()).every(Number.isFinite))})
  }
  for(const r of rows.filter(r=>r.f%4===0))console.log(
    r.f,r.phase,'knees',r.kneeL.toFixed(0),r.kneeR.toFixed(0),'spread',r.spread.toFixed(2),
    'chestFromUp',r.chest.toFixed(0),'elbows',r.elbowL.toFixed(0),r.elbowR.toFixed(0),'finite',r.finite)
  const hold=rows.filter(r=>r.phase==='swing'&&r.f>30)
  console.log('HOLD: knees max',Math.max(...hold.map(r=>Math.max(r.kneeL,r.kneeR))).toFixed(1),
    'spread max',Math.max(...hold.map(r=>r.spread)).toFixed(2),
    'chest min',Math.min(...hold.map(r=>r.chest)).toFixed(0),'chest max',Math.max(...hold.map(r=>r.chest)).toFixed(0))
  console.log('ALL FINITE',rows.every(r=>r.finite))
}else if(mode==='--swallow'){
  // Hold a swing, release, then a dive — all with the take pinned to 9.
  // The swallow's own read: the wing hand travels AHEAD of its shoulder
  // through the hold (the swan's hands trail behind), the legs stream
  // long together, the elbows stay soft.
  const anchor=new Vector3(0,16,-6)
  const {animate,root,bones}=rig()
  const rows=[]
  const base={dive:false,touchdown:Infinity,clearance:150,impact:0,windup:false,
    hand:1,anchor,tension:1.6,catchAge:Infinity,catchSpeed:70,hoist:null,holdDist:0,
    releaseQuality:0,releaseRise:0,runWall:null,wall:null,sample:null,grade:null,
    support:null,beam:null,water:null,gliding:false,trickGate:false,wetTouch:false,move:null,moveAge:0}
  for(let f=0;f<150;f++){
    const t=f/60
    const phase=f<72?'swing':f<86?'air':'dive'
    const action={...base,mode:phase==='swing'?'swing':'air',age:t,
      velocity:phase==='swing'?new Vector3(0,-2,14):phase==='air'?new Vector3(0,-6,16):new Vector3(0,-16,3),
      dive:phase==='dive',anchor:phase==='swing'?anchor:null,
      clearance:phase==='swing'?40:80,touchdown:Infinity}
    root.position.set(0,0,0);root.rotation.y=0
    animate(t,1/60,14,f===0,action)
    root.updateMatrixWorld(true)
    const shoulderOf=side=>at(bones,'upperarm'+side)
    const handAhead=sides=>Math.max(...sides.map(s=>at(bones,'hand'+s).z-shoulderOf(s).z))
    rows.push({f,phase,kneeL:knee(bones,'_l'),kneeR:knee(bones,'_r'),spread:spreadOf(bones),
      chest:chestFromUp(bones),elbowL:elbow(bones,'_l'),elbowR:elbow(bones,'_r'),
      wing:handAhead(['_l','_r']),
      finite:bones.every(b=>b.quaternion.toArray().concat(b.position.toArray()).every(Number.isFinite))})
  }
  for(const r of rows.filter(r=>r.f%4===0))console.log(
    r.f,r.phase,'knees',r.kneeL.toFixed(0),r.kneeR.toFixed(0),'spread',r.spread.toFixed(2),
    'chestFromUp',r.chest.toFixed(0),'elbows',r.elbowL.toFixed(0),r.elbowR.toFixed(0),
    'wing+',r.wing.toFixed(2),'finite',r.finite)
  const hold=rows.filter(r=>r.phase==='swing'&&r.f>=36&&r.f<=70)
  console.log('HOLD: knees max',Math.max(...hold.map(r=>Math.max(r.kneeL,r.kneeR))).toFixed(1),
    'spread max',Math.max(...hold.map(r=>r.spread)).toFixed(2),
    'elbows max',Math.max(...hold.map(r=>Math.max(r.elbowL,r.elbowR))).toFixed(1),
    'wing min',Math.min(...hold.map(r=>r.wing)).toFixed(2),'wing max',Math.max(...hold.map(r=>r.wing)).toFixed(2),
    'chest min',Math.min(...hold.map(r=>r.chest)).toFixed(0),'chest max',Math.max(...hold.map(r=>r.chest)).toFixed(0))
  console.log('ALL FINITE',rows.every(r=>r.finite))
}else if(mode==='--helix'){
  // Hold a swing, release, then a dive — all with the take pinned to 10.
  // The helix's own reads: the legs staggered one ahead of the other along
  // the course (a fore-aft split the still arches never show — they stream
  // together), the shoulders wound out of alignment with one another, one
  // elbow folded across (the wound arm), the chest still near upright, the
  // knees soft.
  const anchor=new Vector3(0,16,-6)
  const {animate,root,bones}=rig()
  const rows=[]
  const base={dive:false,touchdown:Infinity,clearance:150,impact:0,windup:false,
    hand:1,anchor,tension:1.6,catchAge:Infinity,catchSpeed:70,hoist:null,holdDist:0,
    releaseQuality:0,releaseRise:0,runWall:null,wall:null,sample:null,grade:null,
    support:null,beam:null,water:null,gliding:false,trickGate:false,wetTouch:false,move:null,moveAge:0}
  for(let f=0;f<150;f++){
    const t=f/60
    const phase=f<72?'swing':f<86?'air':'dive'
    const action={...base,mode:phase==='swing'?'swing':'air',age:t,
      velocity:phase==='swing'?new Vector3(0,-2,14):phase==='air'?new Vector3(0,-6,16):new Vector3(0,-16,3),
      dive:phase==='dive',anchor:phase==='swing'?anchor:null,
      clearance:phase==='swing'?40:80,touchdown:Infinity}
    root.position.set(0,0,0);root.rotation.y=0
    animate(t,1/60,14,f===0,action)
    root.updateMatrixWorld(true)
    const stagger=Math.abs(at(bones,'foot_l').z-at(bones,'foot_r').z)
    const shoulders=Math.abs(at(bones,'upperarm_l').z-at(bones,'upperarm_r').z)
    const hands=Math.max(at(bones,'hand_l').z,at(bones,'hand_r').z)-
      Math.min(at(bones,'hand_l').z,at(bones,'hand_r').z)
    rows.push({f,phase,kneeL:knee(bones,'_l'),kneeR:knee(bones,'_r'),spread:spreadOf(bones),
      chest:chestFromUp(bones),elbowL:elbow(bones,'_l'),elbowR:elbow(bones,'_r'),
      stagger,shoulders,hands,
      finite:bones.every(b=>b.quaternion.toArray().concat(b.position.toArray()).every(Number.isFinite))})
  }
  for(const r of rows.filter(r=>r.f%4===0))console.log(
    r.f,r.phase,'knees',r.kneeL.toFixed(0),r.kneeR.toFixed(0),'spread',r.spread.toFixed(2),
    'chestFromUp',r.chest.toFixed(0),'elbows',r.elbowL.toFixed(0),r.elbowR.toFixed(0),
    'stag',r.stagger.toFixed(2),'shld',r.shoulders.toFixed(2),'hands',r.hands.toFixed(2),'finite',r.finite)
  const hold=rows.filter(r=>r.phase==='swing'&&r.f>=36&&r.f<=70)
  console.log('HOLD: knees max',Math.max(...hold.map(r=>Math.max(r.kneeL,r.kneeR))).toFixed(1),
    'spread max',Math.max(...hold.map(r=>r.spread)).toFixed(2),
    'stagger min',Math.min(...hold.map(r=>r.stagger)).toFixed(2),'stagger max',Math.max(...hold.map(r=>r.stagger)).toFixed(2),
    'shoulders min',Math.min(...hold.map(r=>r.shoulders)).toFixed(2),
    'hands min',Math.min(...hold.map(r=>r.hands)).toFixed(2),
    'elbow max',Math.max(...hold.map(r=>Math.max(r.elbowL,r.elbowR))).toFixed(1),
    'elbow min',Math.min(...hold.map(r=>Math.min(r.elbowL,r.elbowR))).toFixed(1),
    'chest min',Math.min(...hold.map(r=>r.chest)).toFixed(0),'chest max',Math.max(...hold.map(r=>r.chest)).toFixed(0))
  console.log('ALL FINITE',rows.every(r=>r.finite))
}else if(mode==='--sail'){
  // Hold a swing, release, then a dive — all with the take pinned to 11.
  // The sail's own reads: the shoulders stacked one over the other in the
  // WORLD frame (the vertical separation the face-up arches never show —
  // theirs split along the course), the legs streaming together fore-aft
  // (the anti-helix read: the helix's stagger never closes below .21 m),
  // the knees soft, the chest laid like the arches, the free arm's elbow
  // soft.
  const anchor=new Vector3(0,16,-6)
  const {animate,root,bones}=rig()
  const rows=[]
  const base={dive:false,touchdown:Infinity,clearance:150,impact:0,windup:false,
    hand:1,anchor,tension:1.6,catchAge:Infinity,catchSpeed:70,hoist:null,holdDist:0,
    releaseQuality:0,releaseRise:0,runWall:null,wall:null,sample:null,grade:null,
    support:null,beam:null,water:null,gliding:false,trickGate:false,wetTouch:false,move:null,moveAge:0}
  for(let f=0;f<150;f++){
    const t=f/60
    const phase=f<72?'swing':f<86?'air':'dive'
    const action={...base,mode:phase==='swing'?'swing':'air',age:t,
      velocity:phase==='swing'?new Vector3(0,-2,14):phase==='air'?new Vector3(0,-6,16):new Vector3(0,-16,3),
      dive:phase==='dive',anchor:phase==='swing'?anchor:null,
      clearance:phase==='swing'?40:80,touchdown:Infinity}
    root.position.set(0,0,0);root.rotation.y=0
    animate(t,1/60,14,f===0,action)
    root.updateMatrixWorld(true)
    const stack=Math.abs(at(bones,'upperarm_l').y-at(bones,'upperarm_r').y)
    const stagger=Math.abs(at(bones,'foot_l').z-at(bones,'foot_r').z)
    rows.push({f,phase,kneeL:knee(bones,'_l'),kneeR:knee(bones,'_r'),spread:spreadOf(bones),
      chest:chestFromUp(bones),elbowL:elbow(bones,'_l'),elbowR:elbow(bones,'_r'),
      stack,stagger,
      finite:bones.every(b=>b.quaternion.toArray().concat(b.position.toArray()).every(Number.isFinite))})
  }
  for(const r of rows.filter(r=>r.f%4===0))console.log(
    r.f,r.phase,'knees',r.kneeL.toFixed(0),r.kneeR.toFixed(0),'spread',r.spread.toFixed(2),
    'chestFromUp',r.chest.toFixed(0),'elbows',r.elbowL.toFixed(0),r.elbowR.toFixed(0),
    'stack',r.stack.toFixed(2),'stag',r.stagger.toFixed(2),'finite',r.finite)
  const hold=rows.filter(r=>r.phase==='swing'&&r.f>=36&&r.f<=70)
  console.log('HOLD: knees max',Math.max(...hold.map(r=>Math.max(r.kneeL,r.kneeR))).toFixed(1),
    'spread max',Math.max(...hold.map(r=>r.spread)).toFixed(2),
    'stack min',Math.min(...hold.map(r=>r.stack)).toFixed(2),'stack max',Math.max(...hold.map(r=>r.stack)).toFixed(2),
    'stagger max',Math.max(...hold.map(r=>r.stagger)).toFixed(2),
    'elbow max',Math.max(...hold.map(r=>Math.max(r.elbowL,r.elbowR))).toFixed(1),
    'chest min',Math.min(...hold.map(r=>r.chest)).toFixed(0),'chest max',Math.max(...hold.map(r=>r.chest)).toFixed(0))
  console.log('ALL FINITE',rows.every(r=>r.finite))
}else if(mode==='--compass'){
  // Hold a swing, release, then a dive — all with the take pinned to 12.
  // The compass's own reads: the feet split wide apart sideways (the
  // spread no other family opens — every family's hold stays under half
  // a metre), the legs streaming together fore-aft (the split is
  // symmetric, the anti-helix read), the shoulders neither stacked (the
  // anti-sail read) nor split fore-aft (the anti-helix read), the knees
  // near straight, the chest laid like the arches, the elbows soft.
  const anchor=new Vector3(0,16,-6)
  const {animate,root,bones}=rig()
  const rows=[]
  const base={dive:false,touchdown:Infinity,clearance:150,impact:0,windup:false,
    hand:1,anchor,tension:1.6,catchAge:Infinity,catchSpeed:70,hoist:null,holdDist:0,
    releaseQuality:0,releaseRise:0,runWall:null,wall:null,sample:null,grade:null,
    support:null,beam:null,water:null,gliding:false,trickGate:false,wetTouch:false,move:null,moveAge:0}
  for(let f=0;f<150;f++){
    const t=f/60
    const phase=f<72?'swing':f<86?'air':'dive'
    const action={...base,mode:phase==='swing'?'swing':'air',age:t,
      velocity:phase==='swing'?new Vector3(0,-2,14):phase==='air'?new Vector3(0,-6,16):new Vector3(0,-16,3),
      dive:phase==='dive',anchor:phase==='swing'?anchor:null,
      clearance:phase==='swing'?40:80,touchdown:Infinity}
    root.position.set(0,0,0);root.rotation.y=0
    animate(t,1/60,14,f===0,action)
    root.updateMatrixWorld(true)
    const stack=Math.abs(at(bones,'upperarm_l').y-at(bones,'upperarm_r').y)
    const stagger=Math.abs(at(bones,'foot_l').z-at(bones,'foot_r').z)
    const shoulders=Math.abs(at(bones,'upperarm_l').z-at(bones,'upperarm_r').z)
    rows.push({f,phase,kneeL:knee(bones,'_l'),kneeR:knee(bones,'_r'),spread:spreadOf(bones),
      chest:chestFromUp(bones),elbowL:elbow(bones,'_l'),elbowR:elbow(bones,'_r'),
      stack,stagger,shoulders,
      finite:bones.every(b=>b.quaternion.toArray().concat(b.position.toArray()).every(Number.isFinite))})
  }
  for(const r of rows.filter(r=>r.f%4===0))console.log(
    r.f,r.phase,'knees',r.kneeL.toFixed(0),r.kneeR.toFixed(0),'spread',r.spread.toFixed(2),
    'chestFromUp',r.chest.toFixed(0),'elbows',r.elbowL.toFixed(0),r.elbowR.toFixed(0),
    'stack',r.stack.toFixed(2),'stag',r.stagger.toFixed(2),'shld',r.shoulders.toFixed(2),'finite',r.finite)
  const hold=rows.filter(r=>r.phase==='swing'&&r.f>=36&&r.f<=70)
  console.log('HOLD: knees max',Math.max(...hold.map(r=>Math.max(r.kneeL,r.kneeR))).toFixed(1),
    'spread min',Math.min(...hold.map(r=>r.spread)).toFixed(2),'spread max',Math.max(...hold.map(r=>r.spread)).toFixed(2),
    'stagger max',Math.max(...hold.map(r=>r.stagger)).toFixed(2),
    'stack max',Math.max(...hold.map(r=>r.stack)).toFixed(2),
    'shoulders max',Math.max(...hold.map(r=>r.shoulders)).toFixed(2),
    'elbow max',Math.max(...hold.map(r=>Math.max(r.elbowL,r.elbowR))).toFixed(1),
    'chest min',Math.min(...hold.map(r=>r.chest)).toFixed(0),'chest max',Math.max(...hold.map(r=>r.chest)).toFixed(0))
  const dive=rows.filter(r=>r.phase==='dive'&&r.f>=92)
  console.log('DIVE: spread min',Math.min(...dive.map(r=>r.spread)).toFixed(2),
    'stagger max',Math.max(...dive.map(r=>r.stagger)).toFixed(2))
  console.log('ALL FINITE',rows.every(r=>r.finite))
}else if(mode==='--kite'||mode.startsWith('--pin')){
  // Hold a swing, release, then a dive — all under one take pin. The
  // shared reads for every family: the wrists' perpendicular distance
  // from the hip→head axis (the kite's T opens the free wrist clear off
  // the body; every other family keeps its wrists near the line of the
  // spine — a wing thrown ahead or arms pressed low all ride close to
  // that axis), and the wrist-to-wrist span once both arms are free (the
  // release and the dive). --kite prints the full detail; --pin<N> prints
  // the compact HOLD summary the survey walks.
  const anchor=new Vector3(0,16,-6)
  const {animate,root,bones}=rig()
  const rows=[]
  const base={dive:false,touchdown:Infinity,clearance:150,impact:0,windup:false,
    hand:1,anchor,tension:1.6,catchAge:Infinity,catchSpeed:70,hoist:null,holdDist:0,
    releaseQuality:0,releaseRise:0,runWall:null,wall:null,sample:null,grade:null,
    support:null,beam:null,water:null,gliding:false,trickGate:false,wetTouch:false,move:null,moveAge:0}
  const anchorV=new Vector3(0,16,-6)
  const wingOf=()=>{
    // Only the free wrist carries the family's character; the grip wrist
    // rides the anchor for every family. The read is the free wrist's
    // LATERAL offset along the body's own shoulder line — the kite's T
    // opens it wide sideways (the arm lies along the shoulder axis); a
    // wing thrown ahead (the swallow) or arms pressed low along the body
    // (the compass) stand across that axis and read small. The frame
    // comes from the body itself, so the body's lay never skews it.
    const wrists=['_l','_r'].map(side=>at(bones,'hand'+side))
    const free=wrists[0].distanceTo(anchorV)>wrists[1].distanceTo(anchorV)?wrists[0]:wrists[1]
    const shoulderLine=new Vector3().subVectors(at(bones,'upperarm_r'),at(bones,'upperarm_l')).normalize()
    const chest=at(bones,'upperarm_l').clone().add(at(bones,'upperarm_r')).multiplyScalar(.5)
    return Math.abs(free.clone().sub(chest).dot(shoulderLine))
  }
  // A longer air: the release flourish owns the first .46s, so the
  // family's own air line is read past it (f 96+); the dive follows.
  for(let f=0;f<150;f++){
    const t=f/60
    const phase=f<72?'swing':f<108?'air':'dive'
    const action={...base,mode:phase==='swing'?'swing':'air',age:t,
      velocity:phase==='swing'?new Vector3(0,-2,14):phase==='air'?new Vector3(0,-6,16):new Vector3(0,-16,3),
      dive:phase==='dive',anchor:phase==='swing'?anchor:null,
      clearance:phase==='swing'?40:80,touchdown:Infinity}
    root.position.set(0,0,0);root.rotation.y=0
    animate(t,1/60,14,f===0,action)
    root.updateMatrixWorld(true)
    const stack=Math.abs(at(bones,'upperarm_l').y-at(bones,'upperarm_r').y)
    const stagger=Math.abs(at(bones,'foot_l').z-at(bones,'foot_r').z)
    const shoulders=Math.abs(at(bones,'upperarm_l').z-at(bones,'upperarm_r').z)
    const hands=at(bones,'hand_l').distanceTo(at(bones,'hand_r'))
    rows.push({f,phase,kneeL:knee(bones,'_l'),kneeR:knee(bones,'_r'),spread:spreadOf(bones),
      chest:chestFromUp(bones),elbowL:elbow(bones,'_l'),elbowR:elbow(bones,'_r'),
      stack,stagger,shoulders,hands,wing:wingOf(),
      finite:bones.every(b=>b.quaternion.toArray().concat(b.position.toArray()).every(Number.isFinite))})
  }
  const hold=rows.filter(r=>r.phase==='swing'&&r.f>=36&&r.f<=70)
  const air=rows.filter(r=>r.phase==='air'&&r.f>=96)
  const dive=rows.filter(r=>r.phase==='dive'&&r.f>=128)
  const diveEarly=rows.filter(r=>r.phase==='dive'&&r.f>=110&&r.f<=122)
  if(mode==='--kite')for(const r of rows.filter(r=>r.f%4===0))console.log(
    r.f,r.phase,'knees',r.kneeL.toFixed(0),r.kneeR.toFixed(0),'spread',r.spread.toFixed(2),
    'chestFromUp',r.chest.toFixed(0),'elbows',r.elbowL.toFixed(0),r.elbowR.toFixed(0),
    'wing',r.wing.toFixed(2),'hands',r.hands.toFixed(2),
    'stack',r.stack.toFixed(2),'stag',r.stagger.toFixed(2),'shld',r.shoulders.toFixed(2),'finite',r.finite)
  console.log('HOLD: knees max',Math.max(...hold.map(r=>Math.max(r.kneeL,r.kneeR))).toFixed(1),
    'spread max',Math.max(...hold.map(r=>r.spread)).toFixed(2),
    'wing max',Math.max(...hold.map(r=>r.wing)).toFixed(2),
    'hands max',Math.max(...hold.map(r=>r.hands)).toFixed(2),
    'stagger max',Math.max(...hold.map(r=>r.stagger)).toFixed(2),
    'stack max',Math.max(...hold.map(r=>r.stack)).toFixed(2),
    'shoulders max',Math.max(...hold.map(r=>r.shoulders)).toFixed(2),
    'elbow max',Math.max(...hold.map(r=>Math.max(r.elbowL,r.elbowR))).toFixed(1),
    'elbow min',Math.min(...hold.map(r=>Math.min(r.elbowL,r.elbowR))).toFixed(1),
    'chest min',Math.min(...hold.map(r=>r.chest)).toFixed(0),'chest max',Math.max(...hold.map(r=>r.chest)).toFixed(0))
  console.log('AIR: hands min',Math.min(...air.map(r=>r.hands)).toFixed(2),'hands max',Math.max(...air.map(r=>r.hands)).toFixed(2))
  console.log('DIVE: hands min',Math.min(...dive.map(r=>r.hands)).toFixed(2),
    'knees max',Math.max(...dive.map(r=>Math.max(r.kneeL,r.kneeR))).toFixed(1))
  console.log('DIVE88: hands min',Math.min(...diveEarly.map(r=>r.hands)).toFixed(2),
    'hands max',Math.max(...diveEarly.map(r=>r.hands)).toFixed(2),
    'wing min',Math.min(...diveEarly.map(r=>r.wing)).toFixed(2),
    'spread max',Math.max(...diveEarly.map(r=>r.spread)).toFixed(2),
    'stack max',Math.max(...diveEarly.map(r=>r.stack)).toFixed(2),
    'knees max',Math.max(...diveEarly.map(r=>Math.max(r.kneeL,r.kneeR))).toFixed(1))
  console.log('ALL FINITE',rows.every(r=>r.finite))
}else{
  console.log('usage: probe_new_takes.mjs --3pt <vary> | --plumb | --swan | --swallow | --helix | --sail | --compass | --kite | --pin<N>')
}
