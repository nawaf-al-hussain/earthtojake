// The catch unwinds in one envelope, the original's arrest-and-release
// curve on every limb at once — the feel restoration's default (the owner's
// ladder verdict: swing-t2 is the last build whose swing reads like the
// original's). The fork's three-envelope whip stays in the code behind the
// ?ab=damaged pin; this file owns the catch's drawn shape on the default
// path, test/ab-original.test.mjs owns the envelope curves themselves.
import test from 'node:test'
import assert from 'node:assert/strict'

// Pinned to the fast low pendulum (?take=1, read once at import): these tests own
// the catch envelopes — mechanisms every take shares. Riding the seeded
// chooser made them sensitive to every family that joins (each new weight
// reshuffles the stream), so the pin holds them to the take their bands
// were tuned on.
globalThis.__TEST__=true
globalThis.location={search:'?take=1'}
const {Bone,Group,Vector2,Vector3,Vector4}=await import('three')
const {movement}=await import('../src/player/movement.js')
const {hairSpring}=await import('../src/player/hair.js')
const {poseHold}=await import('../src/player/cadence.js')
const {director}=await import('../src/player/phases.js')
const {tree}=await import('../src/crowd/rig-layout.js')

const names=Object.keys(tree)

// The knee's bend, read off one rig's own bones.
function kneeOf(bones,side){
  const world=name=>new Vector3().setFromMatrixPosition(bones.find(b=>b.name===name).matrixWorld)
  const thigh=world('upperleg'+side),k=world('lowerleg'+side),shin=world('foot'+side)
  const a=k.clone().sub(thigh).normalize(),b=shin.clone().sub(k).normalize()
  return Math.acos(Math.max(-1,Math.min(1,a.dot(b))))*180/Math.PI
}

// One pass holds every reading: the drawn pose at each tick, so the
// assertions read the same catch at the frames its envelopes cross. A
// second, catch-free pass runs the same swing on a fresh rig — the twin
// the arm readings compare against. The passes never interleave: the
// drivers keep their latched state (the arrest, the hair, the hold), so
// each pass owns its rig start to finish.
const anchor=new Vector3(0,14,-6)
function pass(withCatch){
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
  const follow=hairSpring(table,root),hold=poseHold(bones),direct=director()
  const rows=[]
  const action={mode:'swing',age:0,dive:false,touchdown:Infinity,clearance:150,
    velocity:new Vector3(0,0,30),speed:30,hand:0,anchor,tension:1.6,
    catchAge:.02,catchSpeed:70,impact:0,windup:false,wetTouch:false,
    move:'swing',moveAge:0,hoist:null,holdDist:0,runWall:null,wall:null,
    releaseQuality:0,releaseRise:0,sample:null,grade:null,support:null,
    beam:null,water:null,gliding:false,trickGate:false}
  for(let f=0;f<100;f++){
    const t=f/60
    action.age=t;action.moveAge=t
    action.catchAge=withCatch ? .02+t : Infinity
    root.position.set(0,0,0);root.rotation.y=0
    const view=direct(action,1/60,f===0)
    hold.restore()
    animate(t,1/60,0,f===0,view)
    follow(1/60,f===0,uniforms.curlLag.value)
    hold.apply(t,1/60,f===0,view,feet.stunt)
    root.updateMatrixWorld(true)
    feet.stroke=0
    assert.ok(bones.every(b=>b.quaternion.toArray().concat(b.position.toArray())
      .every(Number.isFinite)),'the catch stays finite')
    const arm=name=>new Vector3().setFromMatrixPosition(bones.find(b=>b.name===name).matrixWorld)
    const hip=arm('hip')
    const read=()=>{const out={}
      for(const [i,s] of ['_l','_r'].entries())
        out['arm'+i]=arm('hand'+s).distanceTo(hip)
      return out}
    rows.push({t,catchTime:.02+t,kneeR:kneeOf(bones,'_r'),kneeL:kneeOf(bones,'_l'),...read()})
  }
  return rows
}
const rows=pass(true),rowsFree=pass(false)
const at=time=>rows[Math.round(time*60)]
const free=time=>rowsFree[Math.round(time*60)]
// How far the arms read the catch: the widest hip-to-hand gap against
// the same swing's own no-catch twin, both arms considered — the catch
// throws the free arm wide and low, the streaming swing keeps it near.
const whip=t=>Math.max(at(t).arm0-free(t).arm0,at(t).arm1-free(t).arm1)

test('the legs hold the catch while the torso recovers',()=>{
  // Deep in the torso's own release window the knees are still tucked.
  assert.ok(at(.25).kneeR>=62,'the tuck holds past the catch: '+at(.25).kneeR.toFixed(1))
})

test('the shoulders load fast and spring back before the legs let go',()=>{
  // The arms read the catch almost at once: the whip lands in them first.
  assert.ok(whip(.08)>.05,'the arms load at the catch: '+whip(.08).toFixed(3))
  // By the time the torso is mid-recovery the arms are back at the plain
  // swing's own pose — the shoulders sprang back, the legs are still
  // trailing (the next test pins that half).
  assert.ok(whip(.45)<.045,'the shoulders sprang back early: '+whip(.45).toFixed(3))
  // The release runs one way: loaded, then back, no re-whip.
  assert.ok(whip(.2)>whip(.45),'the arm release runs one way: '
    +whip(.2).toFixed(3)+' → '+whip(.45).toFixed(3))
})

test('the whole catch releases on the original\'s one curve',()=>{
  // The restoration's default: one arrest-and-release curve on every limb
  // at once, so by the torso's own window the legs read the streaming
  // swing again — no leg trail behind the torso (the fork's whip draws
  // only behind the ?ab=damaged pin; its own shape stays pinned in
  // test/ab-original.test.mjs through catchEnvelopes).
  assert.ok(Math.abs(at(.63).kneeR-free(.63).kneeR)<4,
    'the legs are out by the torso\'s window: '+at(.63).kneeR.toFixed(1)
    +' against the swing\'s own '+free(.63).kneeR.toFixed(1))
  // And the release runs one way, no re-tuck: one curve, not a wobble.
  assert.ok(at(.45).kneeR>at(.63).kneeR&&at(.63).kneeR>=at(.9).kneeR-.5,
    'the release runs one way: '+at(.45).kneeR.toFixed(1)+' → '+at(.63).kneeR.toFixed(1)
    +' → '+at(.9).kneeR.toFixed(1))
})

test('the whole whip is spent by the second beat',()=>{
  // Past the legs' own window the pose reads the streaming swing again.
  const settled=at(1.3).kneeR
  assert.ok(settled<30,'the legs come all the way out: '+settled.toFixed(1))
  // And they end where a catch-free swing holds them (the same run).
  assert.ok(Math.abs(settled-at(.95).kneeR)<.5,'the release settles, it does not drift')
})
