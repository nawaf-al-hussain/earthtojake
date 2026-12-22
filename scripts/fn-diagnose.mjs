// Diagnostic: why do the hands vanish and the legs stretch on miles-fn?
// Replicates scripts/native-from-gltf.mjs math and prints per-joint evidence.
//   node scripts/fn-diagnose.mjs <source.glb>
import {readFile} from 'node:fs/promises'
import * as T from 'three'
import {tree,names} from '../src/crowd/rig-layout.js'

const SRC=process.argv[2]
const buf=await readFile(SRC)
const jsonLen=buf.readUInt32LE(12)
const rawJson=JSON.parse(buf.subarray(20,20+jsonLen).toString())
const rawJoints=rawJson.skins[0].joints
console.log('source joints:',rawJoints.length,
  'materials:',rawJson.materials.map(m=>m.name).join(' | '))
for(const m of rawJson.materials)
  console.log('  mat',m.name,'ext:',Object.keys(m.extensions??{}).join(',')||'none')

// world frames of the raw descriptor forest (builder lines 52-68)
const rawWorld=[],rawParent=[]
{
  for(let i=0;i<rawJson.nodes.length;i++)
    for(const c of rawJson.nodes[i].children??[])rawParent[c]=i
  const M=i=>{
    if(rawWorld[i])return rawWorld[i]
    const nd=rawJson.nodes[i]
    const m=new T.Matrix4().compose(
      new T.Vector3(...(nd.translation??[0,0,0])),
      new T.Quaternion(...(nd.rotation??[0,0,0,1])),
      new T.Vector3(...(nd.scale??[1,1,1])))
    if(rawParent[i]!==undefined)m.premultiply(M(rawParent[i]))
    rawWorld[i]=m.clone()
    return m
  }
  for(let i=0;i<rawJson.nodes.length;i++)M(i)
}
const nameOf=i=>(rawJson.nodes[i].name||('node'+i))
const byName={}
rawJoints.forEach((i,idx)=>byName[nameOf(i).replace(/_\d+$/,'').toLowerCase()]=idx)

const P=i=>new T.Vector3().setFromMatrixPosition(rawWorld[i])

// --- source segment lengths (Epic chain) ---
const seg=(a,b)=>{const A=P(byName[a]),Bp=P(byName[b]);return A.distanceTo(Bp)}
console.log('\n--- SOURCE leg chain (world, meters) ---')
for(const [a,b] of [['pelvis','thigh_l'],['thigh_l','calf_l'],['calf_l','foot_l'],['foot_l','ball_l'],
  ['pelvis','thigh_r'],['thigh_r','calf_r'],['calf_r','foot_r']])
  console.log(' ',a,'->',b,(byName[a]!==undefined&&byName[b]!==undefined)?seg(a,b).toFixed(3):'n/a')
console.log('--- SOURCE arm chain ---')
for(const [a,b] of [['upperarm_l','lowerarm_l'],['lowerarm_l','hand_l'],
  ['upperarm_r','lowerarm_r'],['lowerarm_r','hand_r']])
  console.log(' ',a,'->',b,(byName[a]!==undefined&&byName[b]!==undefined)?seg(a,b).toFixed(3):'n/a')
const handL=byName['hand_l'],handR=byName['hand_r']
console.log('source hand_l world:',P(handL).toArray().map(x=>+x.toFixed(3)).join(','))
console.log('source hand_r world:',P(handR).toArray().map(x=>+x.toFixed(3)).join(','))

// --- layout tree segment lengths ---
const W={}
for(const n of names){
  const [parent,x,y,z]=tree[n]
  const p=parent?W[parent]:new T.Vector3(0,0,0)
  W[n]=p.clone().add(new T.Vector3(x,y,z))
}
console.log('\n--- LAYOUT leg chain ---')
for(const [a,b] of [['hip','upperleg_l'],['upperleg_l','lowerleg_l'],['lowerleg_l','foot_l'],['foot_l','ball_l'],
  ['upperleg_r','lowerleg_r'],['lowerleg_r','foot_r']])
  console.log(' ',a,'->',b,W[a].distanceTo(W[b]).toFixed(3))
console.log('--- LAYOUT arm chain ---')
for(const [a,b] of [['upperarm_l','lowerarm_l'],['lowerarm_l','hand_l'],
  ['upperarm_r','lowerarm_r'],['lowerarm_r','hand_r']])
  console.log(' ',a,'->',b,W[a].distanceTo(W[b]).toFixed(3))
console.log('layout hand_l world:',W['hand_l'].toArray().map(x=>+x.toFixed(3)).join(','))
console.log('layout hand_r world:',W['hand_r'].toArray().map(x=>+x.toFixed(3)).join(','))
console.log('layout hip world:',W['hip'].toArray().map(x=>+x.toFixed(3)).join(','))

// --- the joint map (builder lines 101-144), replicated ---
const MAP={}
const FACE=/brow|cheek|lip|nose|jaw|eye|teeth|tongue|faceattach|earpiece|fx_/
const RIGID=/cape|backpack|charm|attach/
const LIMBS=['upperarm','lowerarm','hand','thumb','index','middle','ring','pinky',
  'upperarm_twist','lowerarm_twist','upperleg','lowerleg','foot','ball']
const DEFORM={wrist_dn:'lowerarm',wrist_up:'lowerarm',elbow:'lowerarm',
  tricep:'upperarm',upperarm:'upperarm',pec:'spine_03',lat:'spine_03',
  groin:'hip',glute:'hip',knee:'lowerleg',calf:'lowerleg',thigh:'upperleg',
  forearm:'lowerarm'}
for(let i=0;i<rawJoints.length;i++){
  const raw=nameOf(rawJoints[i])
  const n=raw.replace(/_\d+$/,'')
  const low=n.toLowerCase()
  let out=null
  if(raw==='GLTF_created_0_rootJoint'||low==='root')out='root'
  else if(low==='pelvis')out='hip'
  else if(/^spine_0[123]$/.test(low))out=low
  else if(/^spine_0[45]$/.test(low))out='spine_03'
  else if(low==='neck_01')out='neck'
  else if(low==='neck_02'||low==='head')out='head'
  else if(FACE.test(low))out='head'
  else if(RIGID.test(low))out='spine_03'
  else{
    const side=/_l$/.test(low)?'l':/_r$/.test(low)?'r':null
    if(!side){MAP[i]='?noside';continue}
    const baseWide=low.slice(0,-2)
    const fm=baseWide.match(/^(thumb|index|middle|ring|pinky)_(0[123])$/)
    if(fm){out=fm[1]+'_'+fm[2]+'_'+side}
    else{
    const base=baseWide.replace(/_(\d\d)$/,'')
    if(base==='clavicle')out='shoulder_'+side
    else if(base==='thigh')out='upperleg_'+side
    else if(base==='calf')out='lowerleg_'+side
    else if(base==='calf_twist')out='lowerleg_twist_'+side
    else if(base==='thigh_twist')out='upperleg_twist_'+side
    else if(LIMBS.includes(base))out=base+'_'+side
    else if(/^(thumb|index|middle|ring|pinky)_metacarpal$/.test(base))out='hand_'+side
    else if(base.startsWith('deform_')){
      let d=base.slice(7).replace(/_base$/,'')
      let target=DEFORM[d]
      while(!target&&/_(aim|in|out|bk|fr|up|dn)$/.test(d)){
        d=d.replace(/_(aim|in|out|bk|fr|up|dn)$/,'')
        target=DEFORM[d]
      }
      if(!target){MAP[i]='?deform:'+raw;continue}
      out=target==='spine_03'||target==='hip'?target:target+'_'+side
    }
    }
  }
  if(!out){MAP[i]='?miss:'+raw;continue}
  MAP[i]=out
}
const bad=Object.entries(MAP).filter(([,v])=>v.startsWith('?'))
console.log('\nmap failures:',bad.length?bad.map(([k,v])=>v).join(', '):'none')
const missing=[...new Set(Object.values(MAP))].filter(n=>!names.includes(n)&&!n.startsWith('?'))
console.log('mapped onto names the layout lacks:',missing.length?missing.join(','):'none')

// --- unpose matrices + clamps, per joint (builder lines 151-207) ---
const LW={}
for(const n of names)LW[n]=new T.Matrix4().makeTranslation(W[n].x,W[n].y,W[n].z)
const U=rawJoints.map((ni,i)=>{
  const rest=rawWorld[ni]
  const tgt=LW[MAP[i]]
  if(!tgt)return null
  const u=tgt.clone().multiply(rest.clone().invert())
  return u
})
console.log('\n--- UNPOSE per joint (translation magnitude) ---')
const rows=rawJoints.map((ni,i)=>{
  const u=U[i]
  if(!u)return [nameOf(ni),'-','-','nomap']
  const m=Math.hypot(u.elements[12],u.elements[13],u.elements[14])
  return [nameOf(ni),MAP[i],m.toFixed(3),m>=.35?'CLAMPED->identity':'']
})
for(const [,v] of rows.map(r=>r).sort((a,b)=>(b[2]||0)-(a[2]||0)).slice(0,30))
  console.log(' ',v[0].padEnd(28),String(v[1]).padEnd(16),v[2],v[3])
const clamped=rows.filter(r=>r[3]==='CLAMPED->identity')
console.log('clamped joints:',clamped.length)
console.log('  of them hand/finger/thumb:',clamped.filter(r=>/hand|thumb|index|middle|ring|pinky|metacarpal/i.test(r[0])).length)
console.log('  of them leg chain:',clamped.filter(r=>/thigh|calf|foot|ball|toe/i.test(r[0])).length)
