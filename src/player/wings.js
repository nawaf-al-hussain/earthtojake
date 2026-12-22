import * as T from 'three'
import { V } from './atelier.js'

// The web wings, as geometry. Two membranes, one a side, cut in bind-space
// millimetres onto the figure's own skeleton: the leading edge follows the
// underside of each arm (shoulder to hand), the trailing edge runs from the
// armpit down the flank to the hip, and the vertices between carry a mixed
// weight of the two — so when the glide pose (glide.js) abducts the arms,
// the web stretches taut between arm and body with no animation of its own.
//
// Deployment is draw-only: the meshes scale along the figure's span axis
// from a folded sliver behind the back to the full span, driven by the
// eased weight the air solver publishes (feet.wing, from fly.wing). Nothing
// here touches the pose, the motor or the wire — the wings read what the
// game already says and draw it. Out of fuel the tips sag, rotating the
// membranes about the spine; the pose side of the sag lives in glide.js.
//
// `table` must be a cutting table of its own (index.js opens a fresh one
// beside the figure's, before the scan is cut), so the membranes sew into
// a geometry of their own rather than into the body's.

const COLOUR = 0xe8eef2 // webbing white, one group so the shader paints it flat
const INK = 1
const COLS = 7 // along the arm, shoulder to hand
const ROWS = 5 // across, arm edge to the body seam
const BOW = 46 // millimetres the membrane cambers back, fullest mid-span

// The piecewise arm edge: shoulder, upperarm, lowerarm, hand as anchors.
function armPath(table,k,u) {
  const stops=[table.joint('shoulder'+k),table.joint('upperarm'+k),
    table.joint('lowerarm'+k),table.joint('hand'+k)]
  const x=u*(stops.length-1), i=Math.min(stops.length-2,Math.floor(x))
  return stops[i].clone().lerp(stops[i+1],x-i)
}

// The body edge: armpit under the shoulder down the flank to the hip seam.
function bodyPath(table,k,u) {
  const shoulder=table.joint('shoulder'+k), spine=table.joint('spine_01')
  const hipC=table.joint('hip'), hipSide=table.joint('upperleg'+k)
  const armpit=shoulder.clone().lerp(spine,.42).add(V(0,-46,10))
  const seam=hipSide.clone().lerp(hipC,.22).add(V(0,26,0))
  return armpit.lerp(seam,u)
}

// Which bone carries the arm edge at this span, and where the membrane
// roots into the torso.
const armBone=(k,u)=>u<.42?'upperarm'+k:u<.8?'lowerarm'+k:'hand'+k
const bodyBone=(k,u)=>u<.62?'spine_01':'hip'

function membrane(table,side) {
  const k=side>0?'_l':'_r'
  table.panel(COLS,ROWS,(u,v)=>{
    const p=armPath(table,k,u).lerp(bodyPath(table,k,u),v)
    // Camber the web back; fullest mid-span, flat at both edges.
    p.z-=BOW*Math.sin(Math.PI*v)*(1-.35*u)
    const arm=armBone(k,u), body=bodyBone(k,u)
    const w=Math.pow(1-v,1.45)
    return table.put(p,[arm,w,body,1-w],COLOUR,INK,[u,v])
  })
  const {geometry}=table.sew()
  // The side of the axis the arm really hangs on, for the sag.
  const sx=Math.sign(table.joint('hand'+k).x-table.joint('shoulder'+k).x)||1
  return {geometry,sx}
}

// Builds both membranes bound to the figure's own skeleton. `open(i)` must
// hand back a fresh cutting table for each side, i = 0 then 1 (index.js
// opens both beside the figure's, while the scan is still here to measure),
// so each membrane sews into a geometry of its own. `actor` is the sewn
// figure whose skeleton, material and space the membranes share.
export function webWings(open,actor) {
  const meshes=[0,1].map(i=>{
    const side=i===0?1:-1
    const {geometry,sx}=membrane(open(i),side)
    const mesh=new T.SkinnedMesh(geometry,actor.material)
    mesh.name='web-wing'
    mesh.frustumCulled=false
    mesh.castShadow=false
    mesh.visible=false
    mesh.bind(actor.skeleton,new T.Matrix4())
    actor.parent.add(mesh)
    return {mesh,sx}
  })
  // wing: the eased deploy weight (0 folded, 1 bearing the fall). action
  // supplies the fuel fraction for the sag.
  function update(t,dt,reset,action,wing) {
    const out=wing>.02
    const fuel=out?(action?.glide??1):1
    for(const {mesh,sx} of meshes){
      mesh.visible=out
      if(!out)continue
      mesh.scale.set(Math.max(.05,wing),1,1)
      mesh.rotation.z=-sx*(1-fuel)*.26*wing
    }
  }
  return {meshes,update}
}
