// Scenery made as the player nears it, not held from the start.
//
// Some of what stands from the first frame is drawn only from close by: the
// ironwork of a tram tower, the full model of a bridge up the river. Its own
// rule hides it past a distance, yet its vertices waited on the card
// wherever the player was, most of them miles away. Such a part is
// registered here (ctx.approach) as it is built. Its mesh stands in the
// scene from the start, with its material, its name and its rule, as
// before, but holding no vertices: it draws nothing. When the eye or the
// player comes within the part's ring its vertices are built by one of the
// island's workers (approach/makers.js), finished as the scene was at the
// start, sent to the card a frame's worth at a time and given to the mesh.
// Past the ring, and some way more, they leave the card again.
//
// The picture is the same wherever the part can be seen: the ring lies
// beyond the distance its rule shows it within, by enough for the worker
// and the sending at any speed the player moves at, and a build gives the
// same vertices every time. Colliders, lights and ticks are no part of
// this: they are made once, at the start, as ever.
//
// One thing reads a part from afar: the island's wide shadow map, baked
// once as the island loads, from everything that stands then. So a part
// keeps its outline (its positions and index, a third of it) until that
// bake is done, and lets it go in the first frame.
import {BufferGeometry,Mesh} from 'three'
import {pack} from '../render/pack.js'
import {shed} from '../render/trickle.js'
import {CHUNK} from './perf/chunks.js'

// A part is asked for within its show distance and this much more, across
// the ground, and let go that much further out again. FASTEST is quicker
// than the player swings or falls (metres a second): the margin alone is
// three seconds of it, and where the player is heading is watched as well
// (the island's look ahead).
export const RING = {margin:300,linger:260}
export const FASTEST = 100

// Across the ground from a point to the nearest of a line's points,
// [x, z, ...], and the stretches between them.
export function beside(points,p) {
  let best = Infinity
  for (let k = 0; k+3 < points.length; k += 2) {
    const ax = points[k], az = points[k+1], dx = points[k+2]-ax, dz = points[k+3]-az
    const f = Math.max(0,Math.min(1,((p.x-ax)*dx+(p.z-az)*dz)/(dx*dx+dz*dz || 1)))
    best = Math.min(best,Math.hypot(p.x-ax-dx*f,p.z-az-dz*f))
  }
  return best
}

// Across the ground from a point to a part's middle, or to the nearest of
// the lines it lies along. Never more than the distance the part's own
// rule measures.
export const across = (part,p) => part.along ? Math.min(...part.along.map(points => beside(points,p)))
  : Math.hypot(p.x-part.at[0],p.z-part.at[1])

// The distance a part is asked for within, and the one it is let go past.
export const ringOf = part => part.show+(part.margin ?? RING.margin)
export const edgeOf = part => ringOf(part)+(part.linger ?? RING.linger)

// What to do with a part d metres off (the nearest of the eye, the player
// and where the player is heading): 'ask' for it, 'drop' it, or nothing.
export function wanted(d,part) {
  if (part.state === 'down') return d < ringOf(part) ? 'ask' : null
  return d > edgeOf(part) ? 'drop' : null
}

// What the light's bake reads of a geometry: where its triangles are (and,
// for a material cut out by a picture, where the picture lies on them).
// The same buffers, not copies.
export function outline(geometry,cutout = false) {
  const g = new BufferGeometry().setIndex(geometry.index).setAttribute('position',geometry.attributes.position)
  if (cutout && geometry.attributes.uv) g.setAttribute('uv',geometry.attributes.uv)
  return g
}

// A geometry's fields in loads of at most about `bytes` each, to send one
// a frame. (Its index goes with its first draw.)
export function loads(geometry,bytes) {
  const out = []
  let load = null, size = 0
  for (const [name,a] of Object.entries(geometry.attributes)) {
    if (!a.array) continue
    load ??= new BufferGeometry()
    load.setAttribute(name,a)
    size += a.array.byteLength
    if (size < bytes) continue
    out.push(load)
    load = null
    size = 0
  }
  if (load) out.push(load)
  return out
}

// low: the light setting. build(message,priority): runs a job in the
// island's workers and gives what it made. bytes: what is sent to the card
// in a frame, at most. start: where the player begins, across the ground.
export function approaching(ctx,{low = false,build,bytes = 3e6,start = [0,0]}) {
  const parts = []
  let rising = null

  // Finished as the scene was at the start (render/pack.js,
  // render/trickle.js), on a stand-in for the mesh: the mesh itself takes
  // the vertices once all of them are on the card.
  function finish(part,geometry) {
    if (low) {
      const stand = new Mesh(geometry,part.mesh.material)
      stand.userData.dynamic = part.mesh.userData.dynamic
      pack(ctx,{loose:true,meshes:[stand]})
      shed(stand,{pads:ctx.pads})
    }
    part.made = geometry
    part.state = 'rising'
    return loads(geometry,bytes)
  }
  // A load is only a list of buffers to send: it is never drawn. It is
  // kept with its part and disposed with it, for a mesh that was never
  // drawn is not known to the renderer, and disposing it alone would
  // leave its buffers on the card.
  function send(part,load) {
    ctx.send([{geometry:load}])
    part.sent.push(load)
  }
  function raise(part) {
    part.mesh.geometry.dispose()
    part.mesh.geometry = part.made
    part.state = 'up'
    part.up = true
    part.raised?.(part.made)
  }
  // Its vertices leave the card, those sent and never drawn as well.
  function lower(part) {
    if (part.up) part.lowered?.()
    const drawn = part.up ? part.mesh.geometry : part.made
    if (part.up) part.mesh.geometry = new BufferGeometry()
    drawn?.dispose()
    for (const load of part.sent.splice(0)) load.dispose()
    Object.assign(part,{made:null,ready:null,state:'down',up:false,turn:part.turn+1})
    if (rising?.part === part) rising = null
  }
  function ask(part) {
    const turn = ++part.turn
    part.state = 'asked'
    build({kind:'part',...part.make},() => part.gap).then(({geometry}) => {
      if (part.turn === turn) part.ready = geometry
    },error => {
      if (part.turn !== turn) return
      // Not asked for again: it would fail the same way every frame.
      console.warn('Island part '+part.name+': '+String(error?.message ?? error))
      Object.assign(part,{state:'down',held:true})
    })
  }

  // name; at: [x, z], its middle, or along: the lines it lies along,
  // [[x, z, ...], ...]; show: the distance from there its rule shows it
  // within, at most; make: what the worker is asked (the maker's name and
  // what it needs, approach/makers.js). raised(geometry) and lowered(), if
  // given, hear its vertices come and go, for a part whose vertices other
  // meshes share. up: whether its mesh holds its vertices.
  ctx.approach = spec => {
    const part = {...spec,mesh:null,sent:[],made:null,ready:null,turn:0,gap:Infinity,held:false,outline:false,state:'up',up:true}
    // The mesh whose vertices come and go, as it was built. In reach of
    // the start it keeps them, and is let go later like any other. So
    // does one the scenery's cutting takes (perf/chunks.js: a wide mesh
    // that is not rewritten as the game runs), for good.
    part.hold = mesh => {
      const g = mesh.geometry
      part.mesh = mesh
      const cut = g.index && g.index.count/3 >= CHUNK.triangles && mesh.userData.dynamic !== true
      if (across(part,{x:start[0],z:start[1]}) <= edgeOf(part) || !g.index || cut) return mesh
      mesh.geometry = outline(g,!!mesh.material.userData?.cutoutMap)
      Object.assign(part,{outline:true,state:'down',up:false})
      return mesh
    }
    parts.push(part)
    return part
  }
  // The outlines go once the light is baked: by the first frame it is.
  function bare(part) {
    part.mesh.geometry.dispose()
    part.mesh.geometry = new BufferGeometry()
    part.outline = false
  }

  // A frame: each part asked for or let go, and one load of the part on
  // its way sent to the card. eye, player and ahead are points.
  function step(eye,player,ahead) {
    const points = [eye,player,ahead].filter(Boolean)
    for (const part of parts) {
      if (!part.mesh) continue
      if (part.outline) bare(part)
      if (part.held) continue
      const d = Math.min(...points.map(p => across(part,p)))
      part.gap = d-part.show
      const act = wanted(d,part)
      if (act === 'ask') ask(part)
      // A mesh the scenery's cutting took at the start (perf/chunks.js)
      // is not taken apart here: it stays, as it always did.
      else if (act === 'drop' && (part.mesh.children.length || part.mesh.userData.runs)) part.held = true
      else if (act === 'drop') lower(part)
    }
    if (!rising) {
      // The one nearest to showing goes first.
      const part = parts.filter(p => p.ready).sort((a,b) => a.gap-b.gap)[0]
      if (!part) return
      const geometry = part.ready
      part.ready = null
      rising = {part,list:finish(part,geometry)}
      return
    }
    const {part,list} = rising
    if (list.length) return send(part,list.shift())
    raise(part)
    rising = null
  }
  ctx.tick((t,dt,camera,player) => {
    if (camera && ctx.island) step(camera.position,player,ctx.island.ahead)
  })
  return {parts,step}
}
