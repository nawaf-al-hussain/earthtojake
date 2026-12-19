// Retarget harness: drives the real swingBridge in Node against the real
// Biped rig (dumped from the pack) and the game rig as the tests build it,
// and prints where the retargeted bones land, so the mapping is verified
// numerically before any screenshot.
//   node scripts/retarget-harness.mjs
import {Bone,Group,Matrix4,Quaternion,Scene,Vector2,Vector3,Vector4} from 'three'
import {existsSync,readFileSync} from 'node:fs'
import {swingBridge} from '../src/player/spider/bridge.js'
import {names} from '../test/crowd-pattern.mjs'

// The game rig's joint tree, as crowd-pattern builds it (bones with
// identity rest turns, positions from the tree).
const tree={root:[null,0,0,0],hip:['root',0,.95,0],spine_01:['hip',0,.1,0],spine_02:['spine_01',0,.12,0],
  spine_03:['spine_02',0,.12,0],neck:['spine_03',0,.15,0],head:['neck',0,.08,0],head_end:['head',0,.2,0],
  jaw:['head',0,.02,.03],jaw_end:['jaw',0,-.05,.06]}
for(const [side,x] of [['l',1],['r',-1]]){
  const on=(name,parent,dx,dy,dz)=>{tree[name+'_'+side]=[tree[parent]?parent:parent+'_'+side,dx*x,dy,dz]}
  on('eye','head',.03,.08,.08);on('eye_end','eye',0,0,.02)
  on('mouth','head',.02,.02,.09)
  on('eyelid','head',.03,.09,.085);on('eyelid_end','eyelid',0,0,.01)
  on('eyebrow','head',.03,.11,.09)
  on('shoulder','spine_03',.03,.1,0);on('upperarm','shoulder',.13,0,0);on('lowerarm','upperarm',.27,0,0)
  on('hand','lowerarm',.25,0,0)
  ;['thumb','index','middle','ring','pinky'].forEach((finger,i)=>{
    on(finger+'_01','hand',.08,0,.04-.02*i);on(finger+'_02',finger+'_01',.03,0,0)
    on(finger+'_03',finger+'_02',.025,0,0);on(finger+'_end',finger+'_03',.02,0,0)
  })
  on('lowerarm_twist','lowerarm',.12,0,0);on('upperarm_twist','upperarm',.13,0,0)
  on('upperleg','hip',.09,-.05,0);on('lowerleg','upperleg',0,-.42,0);on('foot','lowerleg',0,-.42,0)
  on('ball','foot',0,-.06,.13);on('foot_end','ball',0,0,.07)
  on('lowerleg_twist','lowerleg',0,-.2,0);on('upperleg_twist','upperleg',0,-.2,0)
}

const T={Bone,Group,Matrix4,Quaternion,Vector3}

// The game rig: the REAL rook's skeleton from its dump when it is present
// (the pack's own bind — rotated, negated, the production convention — the
// harness then exercises the transfer against the real bake), else the
// crowd-pattern layout with identity turns.
const rookRoot=new Group()
let rookBones,rookBind,rookKind
if(existsSync('/tmp/rook-rig.json')){
  rookKind='the real rook bind'
  const rd=JSON.parse(readFileSync('/tmp/rook-rig.json','utf8'))
  rookBones=rd.names.map(name=>{const b=new Bone();b.name=name;return b})
  rookBones.forEach((b,i)=>{
    const pi=rd.parents[i]
    if(pi>=0)rookBones[pi].add(b)
    b.position.fromArray(rd.local[i].p)
    b.quaternion.fromArray(rd.local[i].q)
  })
  rookRoot.add(...rookBones.filter(b=>!b.parent))
  rookBind=rd.bind.map(({p,q})=>new Matrix4().compose(
    new Vector3(...p),new Quaternion(...q),new Vector3(1,1,1)))
}else{
  rookKind='the layout rig'
  rookBones=names.map(name=>{const b=new Bone();b.name=name;return b})
  rookBones.forEach(b=>{
    const [parent,x,y,z]=tree[b.name]
    ;(parent?rookBones[names.indexOf(parent)]:rookRoot).add(b)
    b.position.set(x,y,z)
  })
  rookBind=rookBones.map(b=>b.matrixWorld.clone())
}
rookRoot.updateMatrixWorld(true)

// The real Biped rig, from the dump: boot locals from the bind worlds.
const dump=JSON.parse(readFileSync('/tmp/spider-rig.json','utf8'))
const spiderBones=dump.names.map(name=>{const b=new Bone();b.name=name;return b})
spiderBones.forEach((b,i)=>{
  const pi=dump.parents[i]
  ;(pi>=0?spiderBones[pi]:new Group()).add(b)
  const bw=new Matrix4().compose(
    new Vector3(...dump.bind[i].p),new Quaternion(...dump.bind[i].q),new Vector3(1,1,1))
  const rest=bw.clone().invert()
  let parentW=new Matrix4()
  if(pi>=0){
    const pw=new Matrix4().compose(
      new Vector3(...dump.bind[pi].p),new Quaternion(...dump.bind[pi].q),new Vector3(1,1,1))
    parentW=pw
  }
  const local=parentW.clone().invert().multiply(bw)
  const q=new Quaternion(),p=new Vector3(),s=new Vector3()
  local.decompose(p,q,s)
  b.position.copy(p);b.quaternion.copy(q)
})
const spiderRoot=new Group()
// Bip001 is a plain node above the skin's joints (no bind of its own): the
// real hierarchy hangs them under it, at hip height.
const bip001=new Bone();bip001.name='Bip001'
bip001.position.set(0,3.679,0)
spiderRoot.add(bip001)
spiderBones.forEach((b,i)=>{if(dump.parents[i]<0)bip001.add(b)})
// The forearms are plain nodes too (the skin skips them): the hands hang
// off them. Their boot places sit along the upperarm→hand axis.
const forearms={}
for(const side of ['L','R']){
  const up=spiderBones[dump.names.indexOf('Bip001_'+side+'_UpperArm')]
  const hand=spiderBones[dump.names.indexOf('Bip001_'+side+'_Hand')]
  const fore=new Bone();fore.name='Bip001_'+side+'_Forearm'
  up.add(fore)
  fore.position.copy(up.position).lerp(
    hand.position.clone().add(up.position),.55)
  fore.quaternion.identity()
  hand.parent?.remove(hand);fore.add(hand)
  forearms[side]=fore
}
spiderRoot.updateMatrixWorld(true)
const spiderNodes=[bip001,...spiderBones,forearms.L,forearms.R]
const spiderSkeletonBind=dump.bind.map(e=>new Matrix4().compose(
  new Vector3(...e.p),new Quaternion(...e.q),new Vector3(1,1,1)).invert())

// The bridge, exactly as index.js builds it.
const uniforms={look:{value:new Vector4()},motion:{value:new Vector4()},
  recognition:{value:new Vector3()},flow:{value:new Vector3()},
  curlLag:{value:new Vector3()},damp:{value:new Vector2(-1e4,0)},
  time:{value:0}}
const root=new Group()
const feet=[new Vector3(),new Vector3()],eyes=new Vector3()
const makeBridge=()=>swingBridge({
  shadow:{bones:rookBones,bind:rookBind},
  spider:{nodes:spiderNodes,bind:spiderSkeletonBind,bindNames:dump.names},
  root,uniforms,feet,eyes,
})
const bridge=makeBridge()

const action=(mode,extra={})=>({mode,move:null,velocity:new Vector3(0,0,0),
  windup:false,dive:false,impact:0,paused:false,hand:0,age:0,...extra})

// Sanity: the bind worlds of a few Biped bones, for the upright test.
const bindWorldByName=i=>{
  let w=new Matrix4()
  // compose the chain of boot locals up the parents
  const chain=[]
  let n=i
  while(n>=0){chain.unshift(n);n=dump.parents[n]}
  for(const k of chain){
    const l=new Matrix4().compose(
      new Vector3(...dump.bind[k].p),new Quaternion(...dump.bind[k].q),new Vector3(1,1,1))
    w.multiply(l)
  }
  return w}
const qw=m=>{const q=new Quaternion(),p=new Vector3(),s=new Vector3()
  m.decompose(p,q,s);return {q,p}}
const deg=r=>Math.acos(Math.min(1,Math.abs(r)))*180/Math.PI

function probeBoot(label){
  // The thigh/pelvis locals vs their boots: if the locals equal the boots
  // but the worlds fold, the parent chain is off; if the locals differ,
  // the transfer wrote them.
  for(const nm of ['Bip001_Pelvis','Bip001_L_Thigh','Bip001_L_Calf']){
    const i=dump.names.indexOf(nm)
    const b=spiderBones[i]
    const bl=b.quaternion.toArray().map(v=>+v.toFixed(2)).join(',')
    const bp=b.position.toArray().map(v=>+v.toFixed(2)).join(',')
    // The boot local from the dump: parentWorld^-1 x own bind world.
    const bw=new Matrix4().compose(new Vector3(...dump.bind[i].p),
      new Quaternion(...dump.bind[i].q),new Vector3(1,1,1))
    const pi=dump.parents[i]
    const boot=pi>=0?(new Matrix4().compose(new Vector3(...dump.bind[pi].p),
      new Quaternion(...dump.bind[pi].q),new Vector3(1,1,1))).invert().multiply(bw):bw
    const q=new Quaternion(),p=new Vector3(),sc=new Vector3()
    boot.decompose(p,q,sc)
    console.log(label,nm.padEnd(16),'live q',bl,'p',bp)
    console.log('',' '.repeat(14),'boot q',q.toArray().map(v=>+v.toFixed(2)).join(','),'p',p.toArray().map(v=>+v.toFixed(2)).join(','))
  }
}
function diag(label){
  // The game side's thigh/hip world turns at the moment of the report, and
  // what the transfer should answer on the Biped side.
  rookRoot.updateMatrixWorld(true)
  const chainOf=(b,stop)=>{
    let q=new Quaternion()
    const chain=[]
    let n=b
    while(n&&!stop.has(n)){chain.unshift(n);n=n.parent}
    for(const link of chain)q.multiply(link.quaternion)
    return q
  }
  const stop=new Set(rookBones.filter(b=>!b.parent||!rookBones.includes(b.parent)))
  for(const nm of ['hip','upperleg_l','lowerleg_l','foot_l']){
    const b=rookBones.find(x=>x.name===nm)
    const q=chainOf(b,stop)
    console.log(label,nm.padEnd(12),'game world q',q.toArray().map(v=>+v.toFixed(2)).join(','))
  }
}
function report(label){
  spiderRoot.updateMatrixWorld(true)
  const out=[]
  for(const nm of ['Bip001_Pelvis','Bip001_Spine1','Bip001_Head','Bip001_L_Thigh','Bip001_L_Calf','Bip001_L_Foot','Bip001_L_UpperArm','Bip001_L_Forearm']){
    const i=dump.names.indexOf(nm)
    const b=spiderBones[i]
    if(!b){out.push({nm,turn:'MISSING',dp:'-'});continue}
    const live=new Matrix4().compose(b.position,b.quaternion,new Vector3(1,1,1))
    const world=bindWorldByName(i).clone().invert().multiply(live)
    // world of the bone = chain of locals from the armature frame
    let w=new Matrix4()
    let n=i
    const chain=[]
    while(n>=0){chain.unshift(n);n=dump.parents[n]}
    for(const k of chain){
      const bb=spiderBones[k]
      w.multiply(new Matrix4().compose(bb.position,bb.quaternion,new Vector3(1,1,1)))
    }
    const bindW=bindWorldByName(i)
    const {q:ql}=qw(w),{q:qb}=qw(bindW)
    const dot=ql.x*qb.x+ql.y*qb.y+ql.z*qb.z+ql.w*qb.w
    const {p:pl}=qw(w),{p:pb}=qw(bindW)
    out.push({nm,turn:deg(dot).toFixed(1),
      dp:[(pl.x-pb.x).toFixed(2),(pl.y-pb.y).toFixed(2),(pl.z-pb.z).toFixed(2)].join(',')})
  }
  console.log(label)
  for(const o of out)console.log('  '+o.nm.padEnd(20),'offBind turn '+o.turn+'°  place Δ '+o.dp)
}

// World joint places of both figures, hips-centred: the retargeted
// Spider-Man's limbs should land where Carla's are, at the stature ratio.
function limbs(label){
  rookRoot.updateMatrixWorld(true)
  spiderRoot.updateMatrixWorld(true)
  const spot=pairs=>{
    const out={}
    for(const [key,name] of pairs){
      const b=bones=>bones.find(x=>x.name===name)
      const bb=b(rookBones)||b(spiderBones)||b([bip001])
      out[key]=bb?new Vector3().setFromMatrixPosition(bb.matrixWorld):null
    }
    return out
  }
  const carla=spot([['hip','hip'],['head','head'],['handL','hand_l'],
    ['footL','foot_l'],['kneeL','lowerleg_l'],['footR','foot_r']])
  const peter=spot([['hip','Bip001_Pelvis'],['head','Bip001_Head'],['handL','Bip001_L_Hand'],
    ['footL','Bip001_L_Foot'],['kneeL','Bip001_L_Calf'],['footR','Bip001_R_Foot']])
  const ratio=Math.abs(3.679)/(carla.hip?carla.hip.y||.95:.95)
  console.log(label+'  (Carla metres → Spider-Man ×'+ratio.toFixed(2)+', hips-centred)')
  for(const k of ['head','handL','kneeL','footL','footR']){
    if(!carla[k]||!peter[k])continue
    const c=carla[k].clone().sub(carla.hip).multiplyScalar(ratio)
    const s=peter[k].clone().sub(peter.hip)
    console.log('  '+k.padEnd(6),'carla Δ ['+c.x.toFixed(2)+','+c.y.toFixed(2)+','+c.z.toFixed(2)+']',
      ' spidey Δ ['+s.x.toFixed(2)+','+s.y.toFixed(2)+','+s.z.toFixed(2)+']')
  }
}

// Drive: idle, then walk, then a swing.
const dta=1/60
for(let f=0;f<180;f++)bridge.apply(f*dta,dta,0,f===0,action('ground'),1)
diag('IDLE');probeBoot('IDLE');limbs('IDLE after 3s')
for(let f=0;f<180;f++)bridge.apply((180+f)*dta,dta,4.2,false,action('ground'),1)
limbs('WALK after 3s more')
for(let f=0;f<120;f++)bridge.apply((360+f)*dta,dta,5,false,action('swing',{hand:1}),1)
limbs('SWING after 2s more')
