// Inspect the two source models: Gwen's Collada skin (joints, hierarchy,
// bind, units) and Miles's OBJ (stats, bounds, groups). Prints what the
// MAP tables and skeleton fitting need.
import {readFileSync} from 'node:fs'

// --- Gwen: Collada ---
const dae=readFileSync('/home/z/my-project/earthtojake/extracted/gwen/spidergwen.dae','utf8')
const unit=dae.match(/<unit[^>]*>/)?.[0]
const up=dae.match(/<up_axis>[^<]*/)?.[0]
console.log('GWEN unit:',unit,'| up:',up)
const joints=[...dae.matchAll(/sid="(Clown[^"]*)"/g)].map(m=>m[1])
console.log('GWEN joints:',joints.length)
console.log(joints.join(' '))
// Hierarchy: visual_scene nodes with sid + parent id.
const scene=dae.slice(dae.indexOf('<visual_scene'),dae.indexOf('</visual_scene>'))
const nodes=[...scene.matchAll(/<node[^>]*sid="([^"]+)"[^>]*name="([^"]+)"[^>]*>/g)].map(m=>m[1])
console.log('GWEN armature nodes:',nodes.length)
// skin block: bind shape + count of joint matrices
const skin=dae.slice(dae.indexOf('<skin'),dae.indexOf('</skin>'))
console.log('GWEN bind_shape:',skin.match(/<bind_shape_matrix>[^<]{0,60}/)?.[0])
const jnames=skin.match(/<Name_array[^>]*>([^<]+)/)?.[1]?.trim().split(/\s+/)
console.log('GWEN skin joint array:',jnames?.length)
console.log('GWEN inv binds count:',skin.match(/<float_array[^>]*id="[^"]*bind_poses[^"]*"[^>]*count="(\d+)"/)?.[1])
// weights count + vertex count
console.log('GWEN vcount entries:',skin.match(/<vertex_weights[^>]*count="(\d+)"/)?.[1])
const geo=dae.slice(dae.indexOf('<geometry'),dae.indexOf('</geometry>'))
console.log('GWEN vertices:',geo.match(/<float_array[^>]*count="(\d+)"[^>]*position/)?.[1])
console.log('GWEN triangles:',(geo.match(/<p>/g)||[]).length,'primitives')
const mats=[...dae.matchAll(/<material[^>]*name="([^"]+)"/g)].map(m=>m[1])
console.log('GWEN materials:',[...new Set(mats)].join(','))

// --- Miles: OBJ ---
const obj=readFileSync('/home/z/my-project/earthtojake/extracted/miles/M-FF_iOS_HERO_Miles_Morales_Spider-Man_Ultimate/M-FF_iOS_HERO_Miles_Morales_Spider-Man_Ultimate.obj','utf8')
const V=[],lines=obj.split('\n')
let min=[1e9,1e9,1e9],max=[-1e9,-1e9,-1e9],groups=new Set(),usemtl=new Set(),faces=0
for(const l of lines){
  if(l[0]==='v'&&l[1]===' '){
    const p=l.trim().split(/\s+/).map(Number)
    for(let i=0;i<3;i++){min[i]=Math.min(min[i],p[i+1]);max[i]=Math.max(max[i],p[i+1])}
    V.push(p)
  }
  else if(l.startsWith('usemtl'))usemtl.add(l.slice(7).trim())
  else if(l.startsWith('f '))faces++
}
console.log('MILES vertices:',V.length,'faces:',faces)
console.log('MILES bounds min',min.map(n=>n.toFixed(2)),'max',max.map(n=>n.toFixed(2)))
console.log('MILES size',max.map((n,i)=>(n-min[i]).toFixed(2)))
console.log('MILES materials:',[...usemtl].join(','))
const mtl=readFileSync('/home/z/my-project/earthtojake/extracted/miles/M-FF_iOS_HERO_Miles_Morales_Spider-Man_Ultimate/M-FF_iOS_HERO_Miles_Morales_Spider-Man_Ultimate.mtl','utf8')
console.log('MILES mtl maps:',[...mtl.matchAll(/map_Kd\s+(\S+)/g)].map(m=>m[1]).join(', '))
