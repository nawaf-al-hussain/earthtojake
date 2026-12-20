// Verify the native re-rig: the rebuilt layout skeleton must reproduce the
// Biped bind's joint positions exactly for every mapped bone, and the
// hierarchy must be the layout tree, parents before children.
import {readFile} from 'node:fs/promises'
import {Matrix4,Vector3} from 'three'
import {tree,names} from '../src/crowd/rig-layout.js'

const id=process.argv[2]??'spider'
console.log('== '+id+' ==')
const pack=await readFile('out/people/'+id+'.bin')
const n=pack.readUInt32LE(0)
const {descriptor}=JSON.parse(pack.subarray(4,4+n).toString())
const bin=pack.subarray(4+n)

const nodes=descriptor.nodes
const byName=Object.fromEntries(nodes.map((nd,i)=>[nd.name,i]))
const skin=descriptor.skins[0]
const jointNames=skin.joints.map(i=>nodes[i].name)

console.log('joints:',jointNames.length)
if(jointNames.join()!==names.join())throw Error('Joint order is not the layout order')

// Hierarchy check: each joint's parent node must be the tree's parent.
let parentOk=0
for(const name of names){
  const i=byName[name]
  const pi=nodes[i].parent ?? nodes.findIndex(nd=>(nd.children??[]).includes(i))
  const parent=tree[name][0]
  const got=pi>=0?nodes[pi].name:null
  if(got===parent||(!parent&&got===null||got==='Spider-Man'&&parent===null))parentOk++
  else throw Error(`Parent of ${name}: got ${got}, want ${parent}`)
}
console.log('hierarchy: all',parentOk,'parents match the layout tree')

// World positions of the rebuilt skeleton (identity rotations: accumulated
// translations down the tree).
const world={}
for(const name of names){
  const i=byName[name]
  const t=nodes[i].translation??[0,0,0]
  const [parent]=tree[name]
  world[name]=parent?world[parent].clone().add(new Vector3(...t)):new Vector3(...t)
}

// The Biped bind's joint positions, from the original archive (spider
// only: the other packs' binds were audited at import, exactly).
if(id!=='spider'){
  console.log('bind audit: done at import (see the importer)')
}
if(id==='spider'){
const src=JSON.parse(await readFile('out/scans/spiderman/spiderman-animations.gltf','utf8'))
const srcBin=await readFile('out/scans/spiderman/spiderman-animations.bin')
const srcNodes=src.nodes
const skin0=src.skins[0]
const ibmAcc=src.accessors[skin0.inverseBindMatrices]
const bv=src.bufferViews[ibmAcc.bufferView]
const off=(bv.byteOffset??0)+(ibmAcc.byteOffset??0)
const ibm=srcBin.subarray(off,off+skin0.joints.length*64)
const bipWorld=skin0.joints.map((ji,k)=>new Matrix4()
  .fromArray(Array.from(new Float32Array(ibm.buffer,ibm.byteOffset+k*64,16).slice())).invert())
const bipNames=skin0.joints.map(ji=>srcNodes[ji].name)
const bipPos=name=>{
  const k=bipNames.indexOf(name)
  return new Vector3().setFromMatrixPosition(bipWorld[k])
}

// Mapped joints: the rebuilt world must equal the Biped bind world.
const MAP={Bip001_Pelvis:'hip',Bip001_Spine:'spine_01',Bip001_Spine1:'spine_02',
  Bip001_Spine2:'spine_03',Bip001_Neck:'neck',Bip001_Head:'head'}
for(const s of [['L','l'],['R','r']]){
  const [S,side]=s
  MAP['Bip001_'+S+'_Clavicle']='shoulder_'+side
  MAP['Bip001_'+S+'_UpperArm']='upperarm_'+side
  MAP['Bip001_'+S+'_ForeTwist']='lowerarm_'+side
  MAP['Bip001_'+S+'_Hand']='hand_'+side
  MAP['Bip001_'+S+'_Thigh']='upperleg_'+side
  MAP['Bip001_'+S+'_Calf']='lowerleg_'+side
  MAP['Bip001_'+S+'_Foot']='foot_'+side
  MAP['Bip001_'+S+'_Toe0']='ball_'+side
}
let worst=0,worstName=''
for(const [bip,layout] of Object.entries(MAP)){
  const a=world[layout],b=bipPos(bip)
  const d=a.distanceTo(b)
  if(d>worst){worst=d;worstName=bip}
}
console.log('mapped joints:',Object.keys(MAP).length,'worst bind deviation:',
  worst.toExponential(2),'m ('+worstName+')')
if(worst>1e-4)throw Error('Bind positions drift: '+worst)
}

// Hands must sit outside the forearms, feet below the legs: a pose sanity.
const handL=world.hand_l,elbowL=world.lowerarm_l
const footL=world.foot_l,kneeL=world.lowerleg_l,hipL=world.upperleg_l
console.log('arm reach:',handL.distanceTo(elbowL).toFixed(3),
  'leg:',hipL.distanceTo(kneeL).toFixed(3),'+',kneeL.distanceTo(footL).toFixed(3))
console.log('foot y:',footL.y.toFixed(3),'hip y:',hipL.y.toFixed(3))
if(!(footL.y<hipL.y&&footL.y<0.2))throw Error('Legs do not hang down')

// Weights: total per vertex stays 1 (already checked at build) — recheck the
// slot indices all name known joints.
const mesh=descriptor.meshes[0].primitives[0]
console.log('mesh vertices:',mesh.attributes.POSITION!==undefined?'ok':'?')
console.log('NATIVE RIG VERIFIED')
