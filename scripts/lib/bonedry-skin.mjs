// Read a BoneDry geodesic-voxel bind back onto a character's layout
// joints. Shared by scripts/alexross-native.mjs and
// scripts/miles-native.mjs: both packs splice the committed
// extracted/*/bonedry-skin.glb weights in place of the old hand-rolled
// nearest-segment weights, and both must PROVE the bind matches their own
// fit (vertex count, per-vertex positions, joint vocabulary) instead of
// trusting a binary blob.
//
//   weights = await readBoneDrySkin(glbPath, VT, order, map?)
//
//   VT     the fit's source-vertex positions (Y-up metres, fit order)
//   order  the rig-layout joint names, in pack order
//   map    optional compact->source vertex map: when the bind mesh keeps
//          only the packed faces' vertices (miles's cut cape), the GLB's
//          vertex i is source vertex map[i]; weights land on source
//          vertices through it. Without it the GLB vertex order IS the
//          source order (alexross drops nothing).
// Returns per SOURCE vertex: [[orderIdx, w], ...] top-4, descending.
import {Document,NodeIO} from '@gltf-transform/core'
import {ALL_EXTENSIONS} from '@gltf-transform/extensions'

export async function readBoneDrySkin(glbPath,VT,order,map=null){
  const io=new NodeIO().registerExtensions(ALL_EXTENSIONS)
  let parsed
  try{parsed=await io.read(glbPath)}
  catch(e){throw Error(glbPath+' missing or unreadable — run the character\'s scripts/*-bonedry.mjs first: '+e.message)}
  const root=parsed.getRoot()
  const skin=root.listSkins()[0]
  if(!skin)throw Error('No skin in the BoneDry bind '+glbPath)
  const jointNames=skin.listJoints().map(n=>n.getName())
  const missing=jointNames.filter(n=>!order.includes(n))
  if(missing.length)throw Error('BoneDry joints outside the layout: '+missing.join(','))
  const prim=root.listMeshes()[0]?.listPrimitives()[0]
  if(!prim)throw Error('No mesh in the BoneDry bind '+glbPath)
  const bp=prim.getAttribute('POSITION').getArray()
  const bj=prim.getAttribute('JOINTS_0').getArray()
  const bw=prim.getAttribute('WEIGHTS_0').getArray()
  const nBind=bp.length/3
  const nFit=map?map.length:VT.length
  if(nBind!==nFit)throw Error('Bind vertex count '+nBind+' != fit '+nFit)
  let far=0
  for(let i=0;i<nBind;i++){
    const v=map?map[i]:i
    const dx=bp[i*3]-VT[v][0],dy=bp[i*3+1]-VT[v][1],dz=bp[i*3+2]-VT[v][2]
    if(Math.hypot(dx,dy,dz)>1e-4)far++
  }
  if(far)throw Error(far+' bind vertices out of the fit\'s vertex order — regenerate with the character\'s scripts/*-bonedry.mjs')
  const w=Array.from({length:VT.length},()=>[])
  for(let i=0;i<nBind;i++){
    const v=map?map[i]:i
    const top=[]
    for(let k=0;k<4;k++){
      if(bw[i*4+k]>0)top.push([order.indexOf(jointNames[bj[i*4+k]]),bw[i*4+k]])
    }
    top.sort((a,b)=>b[1]-a[1])
    w[v]=top
  }
  return w
}
