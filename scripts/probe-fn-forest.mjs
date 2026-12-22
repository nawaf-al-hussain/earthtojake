// Scan the raw GLB node forest for scale/offset outliers among the skin
// joints — the unpose explosion suggests some subtree carries a non-unit
// world scale or a far-away rest offset.
import {readFile} from 'node:fs/promises'
import * as T from 'three'

const buf=await readFile(process.argv[2])
const jsonLen=buf.readUInt32LE(12)
const json=JSON.parse(buf.subarray(20,20+jsonLen).toString())
const world=[]
{
  const parent=[]
  for(let i=0;i<json.nodes.length;i++)
    for(const c of json.nodes[i].children??[])parent[c]=i
  const M=i=>{
    if(world[i])return world[i]
    const nd=json.nodes[i]
    const m=new T.Matrix4().compose(
      new T.Vector3(...(nd.translation??[0,0,0])),
      new T.Quaternion(...(nd.rotation??[0,0,0,1])),
      new T.Vector3(...(nd.scale??[1,1,1])))
    if(parent[i]!==undefined)m.premultiply(M(parent[i]))
    world[i]=m.clone()
    return m
  }
  for(let i=0;i<json.nodes.length;i++)M(i)
}
const jn=json.skins[0].joints
let flagged=0
for(const i of jn){
  const m=world[i].elements
  const sx=Math.hypot(m[0],m[1],m[2]),sy=Math.hypot(m[4],m[5],m[6]),
    sz=Math.hypot(m[8],m[9],m[10])
  if(Math.abs(sx-1)>.02||Math.abs(sy-1)>.02||Math.abs(sz-1)>.02||
    Math.abs(m[12])>1.5||Math.abs(m[13])>2.5||Math.abs(m[14])>1.5){
    if(flagged<12)console.log(json.nodes[i].name,'scale',
      sx.toFixed(2),sy.toFixed(2),sz.toFixed(2),'t',
      m[12].toFixed(2),m[13].toFixed(2),m[14].toFixed(2))
    flagged++
  }
}
console.log('flagged joints:',flagged,'of',jn.length)
// Where do the extremal rest positions sit?
let far=jn[0],farD=0
for(const i of jn){
  const d=new T.Vector3().setFromMatrixPosition(world[i]).length()
  if(d>farD){farD=d;far=i}
}
console.log('farthest joint from origin:',json.nodes[far].name,farD.toFixed(2))
