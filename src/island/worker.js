// Fetches, unpacks and builds the island's pieces away from the page:
// a tile, regions of the far outlines, or the land. What it makes travels
// back in the same parcels the district workers use, its arrays moved
// rather than copied.
import {packer} from '../world/parcel.js'
import {pad,folded} from '../render/pad.js'
import {recorded} from '../render/record.js'
import {free} from '../render/free.js'
import {keepChunks} from '../world/batch.js'
import {gate} from '../gate.js'
import {decodeTile,decodeFar,decodeBase,TILE} from './format.js'
import {buildTile,buildBase} from './build.js'
import {wallFeet} from './far.js'
import {buildFarCity} from './farCity.js'
import {farSolids} from './perf/solid.js'
import {cells,pieces,bounds,FAR} from './perf/chunks.js'
import {heightAt} from './scale.js'
import {dressers} from './dress/index.js'
import {landmarks} from './landmarks/index.js'
import {suppressor} from './seams.js'
import {grounds} from './ground/index.js'
import {area,reverse} from './polygon.js'
import {planFile} from './planFile.js'
import {waterfront} from './water/walk.js'
import {make} from './approach/makers.js'

async function bytes(url) {
  const response = await fetch(url)
  if (!response.ok) throw new Error(response.status+' '+url)
  return new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
}

// A tile's detail is drawn on batches, part by part, and a tenth of it is
// sent: the chunks one part drew on are kept for the part after it
// (world/batch.js), up to this many bytes, not made again for each.
keepChunks(8*1024*1024)

let far = null, feet = null, parks = null, plan = null
// The island's street plan, beside the land file: fetched once a worker,
// and kept as the file's bytes (planFile.js), a tile's rows read for its job.
// The waterfront laid from the plan's shore and pier rows (water/walk.js),
// once a worker.
let shore = null
async function shoreOf(base) {
  shore ??= planOf(base).then(p => p ? waterfront(p) : null).catch(error => { console.error('Island waterfront:',error); return null })
  return shore
}
async function planOf(base) {
  if (!base) return null
  plan ??= fetch(new URL('plan.json',base)).then(r => r.ok ? r.arrayBuffer() : null).then(buffer => buffer ? planFile(buffer) : null)
    .catch(error => { console.error('Island plan:',error); return null })
  return plan
}
// The parks, with their bounds, for the dressers: fetched once a worker.
async function parksNear(url,i,j) {
  if (!dressers.length || !url) return []
  parks ??= decodeBase(await bytes(url)).filter(s => s.kind === 1).map(s => {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity
    const r = s.rings[0]
    for (let k = 0; k < r.length; k += 2) { x0 = Math.min(x0,r[k]); x1 = Math.max(x1,r[k]); z0 = Math.min(z0,r[k+1]); z1 = Math.max(z1,r[k+1]) }
    return {rings:s.rings,box:[x0,z0,x1,z1]}
  })
  const X0 = i*TILE, Z0 = j*TILE
  return parks.filter(p => p.box[0] < X0+TILE && p.box[2] > X0 && p.box[1] < Z0+TILE && p.box[3] > Z0).map(p => p.rings)
}
const towers = f => {
  // The tall ones, for the darker light down in the canyons.
  const out = []
  for (let b = 0; b < f.count; b++) {
    const r = f.ring(b), h = heightAt(f.height[b]/10,r[0],r[1],f.id[b])
    if (h < 63) continue
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity
    for (let i = 0; i < r.length; i += 2) { x0 = Math.min(x0,r[i]); x1 = Math.max(x1,r[i]); z0 = Math.min(z0,r[i+1]); z1 = Math.max(z1,r[i+1]) }
    if ((x1-x0)*(z1-z0) < 180) continue
    out.push((x0+x1)/2,(z0+z1)/2,x1-x0,z1-z0,h)
  }
  return new Float32Array(out)
}

// Every parcel tells the bytes of its buffers. way: a gate (gate.js) on the
// bytes of a job's pieces the page has yet to take. The piece then leaves
// once there is room for it, and tells them as its cost.
function send(id,result,extra={},way=null) {
  const {pack,transfer} = packer()
  const parcel = pack(result,'island'), buffers = transfer()
  const bytes = buffers.reduce((n,b) => n+(b.byteLength ?? 0),0)
  if (!way) return self.postMessage({id,parcel,bytes,...extra},buffers)
  return way.admit(bytes).then(() => self.postMessage({id,parcel,cost:bytes,...extra},buffers))
}
// The gates of the jobs sent that way, by job.
const ways = new Map()

self.onmessage = async ({data}) => {
  // The page has taken a piece (pool.js).
  if (data.taken) { ways.get(data.id)?.done(data.taken); return }
  const {id,kind} = data, began = performance.now()
  try {
    if (kind === 'tile') {
      const tile = decodeTile(await bytes(data.url))
      const fetched = performance.now()
      // The plan on every part: the block engine draws each part of the
      // same blocks (the roadway is laid only with the base).
      const result = buildTile(tile,data.bands,{parks:data.detail === 'fine' ? [] : await parksNear(data.base,tile.i,tile.j),low:!!data.low,detail:data.detail,
        plan:(await planOf(data.base))?.near(tile.i,tile.j) ?? null,water:data.detail === 'mid' || data.detail === 'fine' ? null : (await shoreOf(data.base))?.near(tile.i,tile.j) ?? null})
      // The walls, roofs and roadway join one buffer for all tiles on the
      // page (perf/merged.js), which is written as they come: left as they are.
      // Each layer with an index of 16 bits, in pieces where it must be
      // (perf/chunks.js), and its fields padded (render/pad.js).
      if (result.layers) result.layers = result.layers.flatMap(l => {
        const out = pieces(l)
        // Copied from, not sent: its arrays go back now.
        if (out.length > 1) for (const a of [l.geometry.index,...Object.values(l.geometry.attributes)]) free(a.array)
        return out
      })
      const done = new Map()
      // The trim and the layers are drawn with the page's own surface
      // materials (the trim's, a detail's or a sheet's), which read
      // their fields folded too.
      const drawn = [result.solid,...(result.layers ?? []).map(l => l.geometry)]
      for (const g of drawn) if (g) folded(g,done,free,true)
      for (const g of [result.shade,...drawn]) pad(g,done,null,free)
      send(id,result,{ms:performance.now()-began,fetch:fetched-began})
    } else if (kind === 'far') {
      far ??= decodeFar(await bytes(data.url))
      if (data.towers) send(id,{towers:towers(far)},{part:true})
      // Walls no eye can reach are left out: found once for the island.
      feet ??= wallFeet(far,suppressor())
      // Paced, no more than that many bytes of regions are on their way to
      // the page at once: a region that would pass it waits here, built,
      // and the one after it is not begun, until the page has taken some.
      // A page busy with its own stages would else be sent the whole island
      // to hold until it is free.
      const way = data.paced ? gate(data.paced) : null
      if (way) ways.set(id,way)
      for (const region of data.regions) {
        const r = buildFarCity(far,data.grid,data.bands,region,feet,!!data.simple)
        // The boxes' indices, which are never written again, in squares;
        // of an outline, whose indices are, each tile's box (perf/chunks.js).
        Object.assign(r,data.simple ? squared(r) : boxed(r))
        told(r.walls)
        pad(r.decks,undefined,null,free)
        const leaving = send(id,{region,...r},{part:true},way)
        if (leaving) await leaving
      }
      ways.delete(id)
      self.postMessage({id,done:true,ms:performance.now()-began})
    } else if (kind === 'solid') {
      // A tile that could not be built: the far tier's boxes for its buildings.
      far ??= decodeFar(await bytes(data.url))
      send(id,{shapes:farSolids(far,data.grid,data.bands,data.i,data.j)},{ms:performance.now()-began})
    } else if (kind === 'shores') {
      // The buildings across the rivers, loaded only by the worker that builds them.
      const [{shoreBlocks},{buildFarBlocks}] = await Promise.all([import('./water/shores.js'),import('./farCity.js')])
      // Sorted by square here, so the page need not (perf/chunks.js, chunk);
      // left as built where the page draws them plain.
      const r = buildFarBlocks(shoreBlocks(),{cell:data.cell,solid:true})
      if (!data.plain) Object.assign(r,squared(r))
      told(r.walls)
      send(id,r,{ms:performance.now()-began})
    } else if (kind === 'part') {
      // A part of the scenery that comes as the player nears it (approach.js).
      send(id,{geometry:make(data)},{ms:performance.now()-began})
    } else if (kind === 'base') {
      const shapes = decodeBase(await bytes(data.url))
      // Holes the registries cut in the land, wound against its outline.
      const land = shapes.find(s => s.kind === 0), sign = Math.sign(area(land.rings[0]))
      for (const r of [...landmarks,...grounds]) for (const hole of r.holes ?? [])
        land.rings.push(Math.sign(area(hole)) === sign ? reverse(hole) : hole)
      send(id,{...buildBase(shapes),land:shapes.filter(s => s.kind === 0).flatMap(s => s.rings)},{ms:performance.now()-began})
    }
  } catch (error) {
    ways.delete(id)
    self.postMessage({id,error:String(error?.stack || error)})
  }
}
// The far tier's walls and roofs sorted by square, each its own run
// (perf/runs.js): wallCells and deckCells, or nothing where one would not pay.
function squared({walls,decks}) {
  const out = {}
  const w = walls && cells(walls,FAR), d = decks && cells(decks,FAR)
  if (w) out.wallCells = w
  if (d) out.deckCells = d
  return out
}
const boxed = ({walls,decks,spans}) => ({
  wallBoxes:walls && bounds(walls.index.array,walls.attributes.position.array,spans,1),
  deckBoxes:decks && bounds(decks.index.array,decks.attributes.position.array,spans,3)})
// The far tier's walls, each told once (render/record.js): its material
// reads them no other way.
function told(walls) {
  if (walls && !recorded(walls,['bay','house'])) throw new Error('far walls that are not faces')
}
self.postMessage({ready:true})
