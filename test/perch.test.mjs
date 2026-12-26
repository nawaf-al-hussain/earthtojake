// The gargoyle perch, measured on the headless rig: the palms take the deck
// beside the feet, the arms hang into them, the knees open past the elbows
// and the head comes up against the fold.
import test from 'node:test'
import assert from 'node:assert/strict'
import {Bone,BufferGeometry,Float32BufferAttribute,Group,Matrix4,Quaternion,ShaderMaterial,
  Skeleton,SkinnedMesh,Uint16BufferAttribute,Uint32BufferAttribute,Vector2,Vector3,Vector4} from 'three'
import {movement} from '../src/player/movement.js'
import {hairSpring} from '../src/player/hair.js'
import {poseHold} from '../src/player/cadence.js'
import {director,moveOf} from '../src/player/phases.js'
import {tree} from '../src/crowd/rig-layout.js'
import {V} from '../src/player/atelier.js'

const names=Object.keys(tree)

// The player's own frame (player/index.js) on bones of its own: the same
// harness the crowd tests use to mirror the game's figure.
function own(){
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
  const feet=[new Vector3(),new Vector3()],eyes=new Vector3(),table={bones,bind:bones.map(b=>b.matrixWorld.clone())}
  const animate=movement({table,root,uniforms,feet,eyes})
  const follow=hairSpring(table,root),hold=poseHold(bones),direct=director()
  return {root,bones,feet,table,frame(s,t,dt,reset){
    root.position.set(s.x,s.y,s.z);root.rotation.y=s.yaw
    const action=direct(s.action,dt,reset)
    hold.restore()
    animate(t,dt,s.pace,reset,action)
    follow(dt,reset,uniforms.curlLag.value)
    if(hold.apply(t,dt,reset,action,feet.stunt))root.updateMatrixWorld(true)
    feet.stroke=0
  }}
}

const world=(bones,name)=>{
  const b=bones.find(x=>x.name===name)
  return new Vector3().setFromMatrixPosition(b.matrixWorld)
}
const finite= bones=>bones.every(b=>b.quaternion.toArray().concat(b.position.toArray())
  .every(Number.isFinite))

const air=(extra={})=>({mode:'air',age:0,dive:false,touchdown:Infinity,clearance:150,
  velocity:new Vector3(0,-9,14),speed:0,hand:0,anchor:null,tension:0,catchAge:Infinity,catchSpeed:0,
  impact:0,windup:false,wetTouch:false,move:null,moveAge:0,hoist:null,holdDist:0,runWall:null,wall:null,
  releaseQuality:0,releaseRise:0,sample:null,grade:null,support:null,beam:null,water:null,...extra})

const dt=1/60
function perched(sample=null){
  const m=own(),one={},s={x:0,y:0,z:0,yaw:0,pace:0,action:one}
  let t=0
  const go=(fields,reset=false)=>{t+=dt;s.action=Object.assign(one,fields);m.frame(s,t,dt,reset);m.root.updateMatrixWorld(true)}
  const zip={mode:'swing',move:'point',anchor:new Vector3(0,1,3),hand:1,velocity:new Vector3(0,0,8)}
  go(air(zip),true)
  for(let i=1;i<20;i++)go(air({...zip,moveAge:i*dt,age:i*dt}))
  // The hold picks its take from the beat's variation on its first frame,
  // and a still swing-to-ground landing never redraws it — so the gargoyle
  // is pinned here the same way ?vary pins one in the debug builds
  // (performance.js leaves the drawn variation standing through the hold).
  m.table.rig.beat.variation=.15
  const rest=i=>air({mode:'ground',velocity:new Vector3(),clearance:0,age:i*dt,sample})
  for(let i=0;i<120;i++)go(rest(i))
  return {m,go,rest,at:name=>world(m.bones,name)}
}
const fingers=(m,k)=>m.bones.filter(b=>new RegExp('^(index|middle|ring|pinky|thumb).*'+k+'$').test(b.name))
  .map(b=>new Vector3().setFromMatrixPosition(b.matrixWorld).y)
const palm=(at,k)=>at('hand'+k).add(at('middle_01'+k)).multiplyScalar(.5)
const tilt=(m,name)=>{
  const up=new Vector3(0,1,0).applyQuaternion(m.bones.find(b=>b.name===name).getWorldQuaternion(new Quaternion()))
  return Math.atan2(up.z,up.y)*180/Math.PI
}

test('the gargoyle plants both palms on the deck beside its feet',()=>{
  const {m,at}=perched()
  const hip=at('hip').x
  for(const [k,side] of [['_l',1],['_r',-1]]){
    const hand=palm(at,k)
    assert(hand.y>0 && hand.y<.07,'palm height '+hand.y)
    assert(Math.min(...fingers(m,k))>=0,'no finger under the deck')
    const off=side*(at('hand'+k).x-hip),foot=side*(at('foot'+k).x-hip)
    assert(off>foot+.05,'hand outside the foot')
    assert(side*(at('lowerleg'+k).x-hip)>side*(at('lowerarm'+k).x-hip)+.1,'knee outside the elbow')
    const arm=at('hand'+k).sub(at('upperarm'+k))
    assert(arm.angleTo(new Vector3(0,-1,0))<15*Math.PI/180,'arm hangs into the plant')
    assert(at('lowerleg'+k).y>.08,'knee off the deck')
  }
  assert(Math.abs(at('foot_l').z-at('foot_r').z)<.02,'feet side by side')
  assert(tilt(m,'spine_03')-tilt(m,'head')>25,'the head comes up')
  assert(tilt(m,'hip')-tilt(m,'spine_03')<10,'no kink in the back')
  assert(finite(m.bones))
})

test('the planted palms hold still while she breathes',()=>{
  const {go,rest,at}=perched()
  const start=[palm(at,'_l'),palm(at,'_r')]
  for(let i=120;i<480;i++){
    go(rest(i))
    for(const [n,k] of ['_l','_r'].entries())assert(palm(at,k).distanceTo(start[n])<.02,'palm slid at '+i)
  }
})

test('the palms follow a raised roof and ignore a drop past the ledge',()=>{
  const flat=palm(perched().at,'_l').y
  const raised=perched((x,z)=>({y:z>.25 ? .1 : 0}))
  assert(Math.abs(palm(raised.at,'_l').y-flat-.1)<.03)
  const ledge=perched((x,z)=>({y:z>.25 ? -20 : 0}))
  assert(Math.abs(palm(ledge.at,'_l').y-flat)<.02)
})

test('walking off the perch lets the hands go',()=>{
  const {m,go,at}=perched()
  for(let i=0;i<90;i++)go(air({mode:'ground',velocity:new Vector3(0,0,2.5),clearance:0,age:2+i*dt}))
  assert(at('hand_l').y>.5,'upright again')
  assert(finite(m.bones))
})
