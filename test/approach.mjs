// Shared by the tests of the scenery that comes as the player nears it
// (src/island/approach.js): a page that stands in for the game's, a
// worker's reply crossing to it, and geometry compared to the byte.
import * as T from 'three'
import {packer,unpacker} from '../src/world/parcel.js'
import {approaching} from '../src/island/approach.js'
import {make} from '../src/island/approach/makers.js'

// A page with what the scenery's builders ask of it, and no more: what
// they add, their ticks and the colliders, lights and jobs they ask for.
// approach: whether parts are registered (the island) or not (the city).
export function page({low = false,approach = true,start = [0,0],bytes = 3e6} = {}) {
  const added = [], ticks = [], solids = [], lights = [], jobs = [], sent = []
  const uniform = value => ({value})
  const ctx = {low,scene:{add:o => added.push(o),remove() {}},
    u:{time:uniform(0),night:uniform(0),sun:uniform(new T.Vector3(0,1,0))},
    tick:fn => ticks.push(fn),solid:(...a) => solids.push(a),light:(...a) => lights.push(a),
    // The world's material: one vertex shader for all, as pack() asks.
    material:o => new T.ShaderMaterial({name:o?.name ?? '',vertexColors:true,vertexShader:'void main(){}',fragmentShader:'void main(){}//'+(o?.aerial ?? '')}),
    send:meshes => sent.push(...meshes.map(m => m.geometry))}
  // A worker's part: its job is kept, and answered when the test says.
  const build = (message,priority) => new Promise((resolve,reject) => jobs.push({message,priority,
    answer:() => resolve({geometry:crossed(make(structuredClone(message)))}),fail:error => reject(error)}))
  const driver = approach ? approaching(ctx,{low,build,bytes,start}) : null
  // Play: the island's planner is up, and a frame's ticks run with the eye
  // and the player at p (and the player heading for `ahead`).
  const frame = (p,ahead = p) => {
    ctx.island = {ahead:new T.Vector3(...ahead)}
    const at = new T.Vector3(...p), camera = new T.PerspectiveCamera()
    camera.position.copy(at)
    for (const fn of ticks) fn(0,1/60,camera,at)
  }
  return {ctx,added,ticks,solids,lights,jobs,sent,driver,frame}
}

// What a worker sends, as the page receives it: packed, moved and unpacked.
export function crossed(geometry) {
  const {pack,transfer} = packer(), parcel = pack({geometry},'island')
  const moved = structuredClone(parcel,{transfer:transfer()})
  const unpack = unpacker()
  unpack.prepare(moved)
  return unpack(moved).geometry
}

// Every buffer of a geometry: its name, its form and its bytes.
export const buffers = g => [['index',g.index],...Object.entries(g.attributes).sort(([a],[b]) => a < b ? -1 : 1)]
  .map(([name,a]) => ({name,type:a.array.constructor.name,size:a.itemSize,count:a.count,normalized:a.normalized,usage:a.usage,
    bytes:Buffer.from(a.array.buffer,a.array.byteOffset,a.array.byteLength)}))
// Whether two geometries hold the same buffers, to the byte; else why not.
export function differs(a,b) {
  const x = buffers(a), y = buffers(b)
  if (x.length !== y.length) return 'fields'
  for (const [k,f] of x.entries()) {
    const g = y[k]
    for (const key of ['name','type','size','count','normalized','usage']) if (f[key] !== g[key]) return f.name+' '+key
    if (!f.bytes.equals(g.bytes)) return f.name+' bytes'
  }
  return null
}
// The bytes a geometry holds on the card.
export const weigh = g => buffers(g).reduce((n,f) => n+f.bytes.length,0)
// Promises settle between frames.
export const settle = () => new Promise(resolve => setTimeout(resolve,0))
