import * as T from 'three'
import { cuttingTable } from './atelier.js'
import { figure } from './figure.js'
import { tailor } from './tailor.js'
import { hair } from './hair.js'
import { shoes } from './shoes.js'
import { COAT, NONE } from './wardrobe.js'
import { cavities } from './occlusion.js'

// A person's figure, cut and sewn from their model on the cutting table
// (atelier.js), with its occlusion: the geometry alone, no material. It is
// the costly part of making a person, and needs nothing of the page, so
// others in the city have theirs cut in a worker (cut-worker.js, away()).
export function cut(table, look = {}) {
  figure(table, look)
  table.wear(COAT)
  tailor(table)
  table.wear(NONE)
  const style = look.hair ?? hair
  style(table)
  shoes(table)
  table.wear(NONE)
  const sewn = table.sew()
  cavities(sewn.geometry)
  return sewn
}

// What the cutting table reads of a model, as arrays a worker can be sent:
// the scan's attributes, its index, its bind matrix and its bones' names
// and inverses. Copies: the model itself is not changed.
export function model(asset) {
  const source = asset.scene.getObjectByProperty('isSkinnedMesh',true)
  const {bones, boneInverses} = source.skeleton
  const attributes = {}
  for (const [name,a] of Object.entries(source.geometry.attributes)) {
    const array = new (a.array ?? a.data.array).constructor(a.count*a.itemSize)
    for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) {
      array[i*a.itemSize+k] = a.isInterleavedBufferAttribute ?
        a.data.array[i*a.data.stride+a.offset+k] : a.array[i*a.itemSize+k]
    }
    attributes[name] = {array, size:a.itemSize, normalized:a.normalized}
  }
  const inverses = new Float32Array(16*bones.length)
  boneInverses.forEach((m,i) => m.toArray(inverses,16*i))
  return {
    attributes, index:source.geometry.index?.array.slice() ?? null,
    bind:source.bindMatrix.toArray(new Float32Array(16)),
    names:bones.map(b => b.name), inverses
  }
}

// A stand-in for the model from those arrays, for the cutting table alone.
export function standIn({attributes, index, bind, names, inverses}) {
  const geometry = new T.BufferGeometry()
  for (const [name,{array,size,normalized}] of Object.entries(attributes))
    geometry.setAttribute(name,new T.BufferAttribute(array,size,normalized))
  if (index) geometry.setIndex(new T.BufferAttribute(index,1))
  const bones = names.map(name => Object.assign(new T.Bone(),{name}))
  const mesh = new T.SkinnedMesh(geometry)
  mesh.skeleton = new T.Skeleton(bones,names.map((_,i) => new T.Matrix4().fromArray(inverses,16*i)))
  mesh.bindMatrix.fromArray(bind)
  const scene = new T.Group()
  scene.add(mesh)
  return {scene}
}

// A sewn figure as arrays, and back.
export function flat({geometry, parts}) {
  const attributes = {}
  for (const [name,a] of Object.entries(geometry.attributes))
    attributes[name] = {array:a.array, size:a.itemSize, normalized:a.normalized}
  return {attributes, index:geometry.index.array, parts}
}
export function sewnFrom({attributes, index, parts}) {
  const geometry = new T.BufferGeometry()
  for (const [name,{array,size,normalized}] of Object.entries(attributes))
    geometry.setAttribute(name,new T.BufferAttribute(array,size,normalized))
  geometry.setIndex(new T.BufferAttribute(index,1))
  return {geometry, parts}
}
export function buffers({attributes, index, parts}) {
  return [...Object.values(attributes).map(a => a.array.buffer), index?.buffer, parts?.buffer].filter(Boolean)
}

// A person's figure cut in a worker: resolves with it sewn, or with null
// if it cannot be, when the page cuts it as before. `person` is their id,
// for their look (people/). One worker, let go once nothing waits on it.
let worker = null, next = 0
const waiting = new Map()
export function away(asset, person) {
  if (typeof Worker === 'undefined') return Promise.resolve(null)
  let sent
  try { sent = model(asset) } catch { return Promise.resolve(null) }
  try {
    worker ??= new Worker(new URL('./cut-worker.js',import.meta.url),{type:'module'})
  } catch { return Promise.resolve(null) }
  worker.onmessage ??= ({data}) => settle(data.id, data.sewn ? sewnFrom(data.sewn) : null)
  worker.onerror ??= () => { for (const id of [...waiting.keys()]) settle(id, null) }
  const id = next++
  worker.postMessage({id, person, model:sent}, buffers(sent))
  return new Promise(resolve => waiting.set(id,resolve))
}
function settle(id, sewn) {
  waiting.get(id)?.(sewn)
  waiting.delete(id)
  if (!waiting.size && worker) { worker.terminate(); worker = null }
}

// The same as the page would cut it (makePlayer), from a stand-in.
export function cutFrom(sent, look) {
  return cut(cuttingTable(standIn(sent)), look)
}
