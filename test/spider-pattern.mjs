// A stand-in for Spider-Man's pattern (player/spider/index.js), for the
// crowd's tests: the Biped's joints by name, in a body of about his size,
// bound to a small skinned mesh without a pigment attribute — his geometry,
// unlike the scan's — plus his decoded stances and suit colours.
import {Bone,BufferGeometry,Float32BufferAttribute,Group,Matrix4,ShaderMaterial,Skeleton,SkinnedMesh,
  Uint16BufferAttribute,Vector3} from 'three'
import {mirrored} from '../src/crowd/retarget.js'
import {stances as spiderPose} from '../src/player/spider/stances.js'
import {suitPigment} from '../src/player/spider/pigment.js'
import {figureFragmentOf} from '../src/player/spider/index.js'

// A stand-in for Spider-Man's pattern (player/spider/index.js): the Biped's
// joints by name, in a body of about his size, bound to a small skinned
// mesh without a pigment attribute — his geometry, unlike the scan's.
const tree={Bip001_Pelvis:[null,0,.95,0],Bip001_Spine:['Bip001_Pelvis',0,.1,0],
  Bip001_Spine1:['Bip001_Spine',0,.12,0],Bip001_Spine2:['Bip001_Spine1',0,.12,0],
  Bip001_Neck:['Bip001_Spine2',0,.15,0],Bip001_Head:['Bip001_Neck',0,.08,0]}
for(const [side,x] of [['L',1],['R',-1]]){
  tree['Bip001_'+side+'_UpperArm']=['Bip001_Spine2',.13*x,.1,0]
  tree['Bip001_'+side+'_Forearm']=['Bip001_'+side+'_UpperArm',.27,0,0]
  tree['Bip001_'+side+'_Hand']=['Bip001_'+side+'_Forearm',.25,0,0]
  tree['Bip001_'+side+'_Finger2']=['Bip001_'+side+'_Hand',.08,0,.04]
  tree['Bip001_'+side+'_Thigh']=['Bip001_Pelvis',.09*x,-.05,0]
  tree['Bip001_'+side+'_Calf']=['Bip001_'+side+'_Thigh',0,-.42,0]
  tree['Bip001_'+side+'_Foot']=['Bip001_'+side+'_Calf',0,-.42,0]
  tree['Bip001_'+side+'_Toe0']=['Bip001_'+side+'_Foot',0,-.06,.13]
}
export const boneNames=Object.keys(tree)

// The vertex and fragment sources, shaped as the suit's own (the anchors
// the crowd's adaptation reads), for the pipeline the figures build.
const vertex=/* glsl */`
#include <common>
#include <skinning_pars_vertex>
attribute vec4 pigment;
varying vec2 vUv;
void main(){
  vUv=uv;
  #include <beginnormal_vertex>
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <begin_vertex>
  #include <skinning_vertex>
  vec4 world=modelMatrix*vec4(transformed,1.);
  gl_Position=projectionMatrix*viewMatrix*world;
}`
const fragment=/* glsl */`
uniform sampler2D map;
varying vec2 vUv;
void main(){
  vec3 dye=texture2D(map,vUv).rgb;
  vec3 c=dye;
  gl_FragColor=vec4(c,1.);
}`

export function spiderPattern(vertices=64){
  const root=new Group()
  const bones=boneNames.map(name=>{const b=new Bone();b.name=name;return b})
  bones.forEach(b=>{
    const [parent,x,y,z]=tree[b.name]
    ;(parent?bones[boneNames.indexOf(parent)]:root).add(b)
    b.position.set(x,y,z)
  })
  root.updateMatrixWorld(true)
  const bind=bones.map(b=>b.matrixWorld.clone())
  const geometry=new BufferGeometry()
  geometry.setAttribute('position',new Float32BufferAttribute(new Float32Array(vertices*3),3))
  geometry.setAttribute('uv',new Float32BufferAttribute(new Float32Array(vertices*2),2))
  geometry.setAttribute('skinIndex',new Uint16BufferAttribute(new Uint16Array(vertices*4),4))
  geometry.setAttribute('skinWeight',new Float32BufferAttribute(new Float32Array(vertices*4).fill(.25),4))
  geometry.setIndex(new Uint16BufferAttribute(Uint16Array.from({length:(vertices-2)*3},(_,i)=>(i/3|0)+i%3),1))
  const material=new ShaderMaterial({uniforms:{},vertexShader:vertex,fragmentShader:fragment})
  const mesh=new SkinnedMesh(geometry,material)
  root.add(mesh)
  mesh.bind(new Skeleton(bones),new Matrix4())
  const hand=bones[boneNames.indexOf('Bip001_L_Hand')]
  const exits=[[{point:new Vector3(),bone:hand,weight:1}],[{point:new Vector3(),bone:hand,weight:1}]]
  // As the player's pattern carries it: the bind at rest in the character's
  // own frame, the figure fragment adapter, no outfit painting pieces.
  return {mesh,bones,bind,base:mesh.skeleton.boneInverses,exits,uniforms:material.uniforms,hang:new Matrix4(),
    cut:null,parts:null,accent:null,kind:'spider',figureFragment:figureFragmentOf}
}

// Spider-Man's stances, decoded as the crowd's are (actors.js): little
// endian int16 millimetres, the swing's frames mirrored for the other hand.
export function spiderDecoded(){
  const bytes=Uint8Array.from(atob(spiderPose.data),c=>c.charCodeAt(0))
  const raw=new Int16Array(bytes.buffer,bytes.byteOffset)
  const J=spiderPose.names.length,frames=raw.length/(J*3),swing=spiderPose.clips.swing
  const joints=new Float32Array((frames+(swing?.n??0))*J*3)
  for(let i=0;i<raw.length;i++)joints[i]=raw[i]/1000
  for(let k=0;k<(swing?.n??0);k++)mirrored(joints,spiderPose.names,swing.at+k,joints,frames+k)
  return {joints,names:spiderPose.names,frames:frames+(swing?.n??0),
    other:swing?frames-swing.at:0,recorded:frames}
}

// The suit's colours, a vertex each, as the figures' outfits read them.
export const spiderColours=()=>{
  const bytes=Uint8Array.from(atob(suitPigment),c=>c.charCodeAt(0))
  const out=new Float32Array(bytes.length)
  for(let i=0;i<bytes.length;i++)out[i]=bytes[i]/255
  return out
}

