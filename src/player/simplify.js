import { MeshoptSimplifier } from 'meshoptimizer'

// How far the figure's shadow index is simplified (shade.js): about this
// share of the triangles, within this error, relative to the figure's size.
export const shade = {share:.35,error:.004}

// A simplified copy of index over positions (3 numbers a vertex). The open
// edges of the cloth and the hair stay where they are unless `open`, which
// lets them draw in too: only for a figure too small on screen to show it.
export async function simpler(index,position,{share = shade.share,error = shade.error,open = false} = {}) {
  await MeshoptSimplifier.ready
  const target = Math.floor(index.length/3*share)*3
  return MeshoptSimplifier.simplify(Uint32Array.from(index),position,3,target,error,open ? [] : ['LockBorder'])[0]
}
