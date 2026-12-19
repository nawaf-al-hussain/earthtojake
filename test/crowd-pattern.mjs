// A stand-in for a person's pattern (player/index.js), for the crowd's
// tests: the rig's bones by name, in a body of about the game's own size,
// bound to a small skinned mesh.
import {tree} from '../src/crowd/rig-layout.js'
import {Bone,BufferGeometry,Float32BufferAttribute,Group,Matrix4,ShaderMaterial,Skeleton,SkinnedMesh,
  Uint16BufferAttribute,Vector3} from 'three'

export const names=Object.keys(tree)

export function pattern(vertices=64){
  const root=new Group()
  const bones=names.map(name=>{const b=new Bone();b.name=name;return b})
  bones.forEach(b=>{
    const [parent,x,y,z]=tree[b.name]
    ;(parent?bones[names.indexOf(parent)]:root).add(b)
    b.position.set(x,y,z)
  })
  root.updateMatrixWorld(true)
  const bind=bones.map(b=>b.matrixWorld.clone())
  const geometry=new BufferGeometry()
  geometry.setAttribute('position',new Float32BufferAttribute(new Float32Array(vertices*3),3))
  geometry.setAttribute('skinIndex',new Uint16BufferAttribute(new Uint16Array(vertices*4),4))
  geometry.setAttribute('skinWeight',new Float32BufferAttribute(new Float32Array(vertices*4).fill(.25),4))
  geometry.setAttribute('pigment',new Float32BufferAttribute(new Float32Array(vertices*4),4))
  // A strip of triangles over the vertices.
  geometry.setIndex(new Uint16BufferAttribute(Uint16Array.from({length:(vertices-2)*3},(_,i)=>(i/3|0)+i%3),1))
  const material=new ShaderMaterial({uniforms:{paint:{value:1}},vertexShader:'void main(){}',fragmentShader:'void main(){}'})
  const mesh=new SkinnedMesh(geometry,material)
  root.add(mesh)
  mesh.bind(new Skeleton(bones),new Matrix4())
  const hand=bones[names.indexOf('hand_l')]
  const exits=[[{point:new Vector3(),bone:hand,weight:1}],[{point:new Vector3(),bone:hand,weight:1}]]
  return {mesh,bones,bind,exits,uniforms:material.uniforms,hang:new Matrix4(),
    cut:new Float32Array(vertices*4),parts:new Uint8Array(vertices),accent:null}
}
