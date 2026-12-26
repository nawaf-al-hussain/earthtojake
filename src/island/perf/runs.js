// A mesh whose index is sorted by ground square (chunks.js) draws only some
// of its squares, in one of two ways; the picture is the same in both.
//
// view: the squares that are on (within its reach) and in the view of the
// camera that draws it, each square's run of the index in one draw of them
// all (WEBGL_multi_draw). A triangle outside the view makes no pixel. Each
// square keeps its own run, not joined to its neighbours: the browser
// checks the indices of each run it is given once and remembers them, and
// runs that changed with every turn of the view cost a fresh check each
// frame.
//
// reach: as before the squares were drawn by view. A layer judged in reach
// by larger ground (groups) draws each such ground that is on and in view,
// its runs joined with their neighbours; any other mesh draws whole. This
// is the way without the extension, and on an iPhone or iPad (splitMode).
//
// The range is set for that draw alone and put back after it, so a pass
// that draws the geometry another way (a shadow's proxy of the mesh) draws
// all of it.
import {Frustum,Matrix4,Sphere} from 'three'
import {SQUARE} from './chunks.js'

// How this page draws its squares: by view where the browser can draw
// several runs at once, which the field found as fast or faster on every
// card, and by reach where it cannot. ?split=view|reach asks for one.
// An iPhone or iPad (apple: its card; coarse: a touch screen) draws by
// reach whatever it can do. Half of them drew each way for a week, and of
// some 62,000 of their pages still in play after half a minute three in
// four drew by reach: the browser had ended most of the others, where
// every other phone kept as many of each. Their browser, as its source
// reads, rewrites an index for the card wherever a program has a flat
// field (the walls': bay, house, coat), and keeps a copy for each range of
// the index a draw starts at: by view each square is such a range, and
// each turn of the camera brings new ones. Where it lets the page say
// which corner a flat field is read at, none is rewritten (render/open.js,
// first); it draws by reach all the same until the field has shown that.
export const splits = ['view','reach']
export function splitMode(asked,multi,apple = false,coarse = true) {
  if (!multi) return 'reach'
  if (splits.includes(asked)) return asked
  return apple && coarse ? 'reach' : 'view'
}

// How this page draws the scenery seen from everywhere (chunks.js, chunk)
// and the far blocks round the player, whose index is written again as near
// tiles come and go:
//   runs   by their squares in view, as the tiles' layers are, where the
//          browser can draw several runs at once;
//   plain  as before they were: the scenery cut into meshes of its own, a
//          draw each, and the far blocks drawn whole.
// The picture is the same either way. A computer with Apple graphics draws
// them plain: since they were drawn by runs there, it lost its graphics in
// play many times as often. ?wide=runs|plain asks for one. The tiles'
// layers and the far boxes are drawn by squares (splitMode) either way.
export const wides = ['runs','plain']
export function wideMode(asked,apple = false,coarse = true) {
  if (wides.includes(asked)) return asked
  return apple && !coarse ? 'plain' : 'runs'
}

// gl: the renderer's context; mode: 'view' or 'reach'. Returns
// {multi, mode, attach(mesh, cells, on, groups)}.
export function runner(gl,mode = 'view') {
  let ext = gl?.getExtension?.('WEBGL_multi_draw') ?? null
  if (!ext) mode = 'reach'
  // The runs of the draw about to be made, taken by the next drawElements.
  let next = null, tried = false
  if (gl?.drawElements) {
    const plain = gl.drawElements
    gl.drawElements = function (mode,count,type,offset) {
      const r = next
      next = null
      const size = type === gl.UNSIGNED_INT ? 4 : type === gl.UNSIGNED_SHORT ? 2 : 1
      // Only the draw the runs were worked out for takes them: one of the
      // range they set. Any other is drawn as asked.
      if (!r || count !== r.count || offset !== r.start*size) return plain.call(this,mode,count,type,offset)
      for (let k = 0; k < r.n; k++) r.bytes[k] = r.starts[k]*size
      if (ext) {
        // A browser that refuses a draw of several runs it should take
        // (Safari 15.4 did) draws this page each run on its own, by reach.
        if (!tried) while (gl.getError());
        ext.multiDrawElementsWEBGL(mode,r.counts,0,type,r.bytes,0,r.n)
        if (!tried) {
          tried = true
          if (gl.getError()) { ext = null; out.mode = 'reach' }
        }
      }
      else for (let k = 0; k < r.n; k++) plain.call(this,mode,r.counts[k],type,r.bytes[k])
    }
  }
  // The view of the camera drawing now, worked out once a draw call of the
  // renderer for every mesh it draws (the island's stand where their
  // vertices are, so it is the same for all of them).
  const frustum = new Frustum(), view = new Matrix4(), sphere = new Sphere()
  let seen = null, frame = -1
  const look = (renderer,camera) => {
    const now = renderer?.info.render.frame ?? -1
    if (camera === seen && now === frame && now >= 0) return
    seen = camera
    frame = now
    view.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)
    // As the renderer's own: a camera drawn into a reversed depth buffer
    // has its near and far planes the other way round.
    frustum.setFromProjectionMatrix(view,camera.coordinateSystem,camera.reversedDepth)
  }
  const inView = (x,y,z,radius) => {
    sphere.center.set(x,y,z)
    sphere.radius = radius
    return frustum.intersectsSphere(sphere)
  }
  // cells: chunks.js's squares of the mesh's index; on: a byte a square,
  // 1 where it is within reach (all, if not given); groups: the larger
  // ground a layer is judged in reach by, [{sphere: [x, y, z, r],
  // members: [square, ...]}]. The mesh stands where its vertices are.
  function attach(mesh,cells,on = null,groups = null) {
    const n = cells.length/SQUARE
    const r = {n:0,start:0,count:0,starts:new Int32Array(n),counts:new Int32Array(n),bytes:new Int32Array(n)}
    const picked = new Uint8Array(n)
    // The squares are of this mesh's index: chunk() leaves it whole, and
    // the hook does nothing for any other geometry it is handed.
    mesh.userData.runs = true
    mesh.onBeforeRender = (renderer,scene,camera,geometry) => {
      next = null
      if (out.mode === 'reach' && !groups || geometry !== mesh.geometry) return
      look(renderer,camera)
      let runs = 0
      if (out.mode === 'view') {
        for (let k = 0, i = 0; k < n; k++, i += SQUARE) {
          if (on && on[k] !== 1) continue
          if (!inView(cells[i+2],cells[i+3],cells[i+4],cells[i+5])) continue
          r.starts[runs] = cells[i]
          r.counts[runs] = cells[i+1]
          runs++
        }
      } else {
        picked.fill(0)
        for (const {sphere:s,members} of groups) {
          if (on && !members.some(k => on[k] === 1)) continue
          if (inView(s[0],s[1],s[2],s[3])) for (const k of members) picked[k] = 1
        }
        // In the index's own order, neighbours joined.
        for (let k = 0, i = 0; k < n; k++, i += SQUARE) {
          if (!picked[k]) continue
          if (runs && r.starts[runs-1]+r.counts[runs-1] === cells[i]) r.counts[runs-1] += cells[i+1]
          else { r.starts[runs] = cells[i]; r.counts[runs] = cells[i+1]; runs++ }
        }
      }
      r.n = runs
      const range = geometry.drawRange
      r.was = range.start
      r.wasCount = range.count
      range.start = runs ? r.starts[0] : 0
      range.count = runs ? r.starts[runs-1]+r.counts[runs-1]-range.start : 0
      r.start = range.start
      r.count = range.count
      next = runs > 1 ? r : null
    }
    mesh.onAfterRender = (renderer,scene,camera,geometry) => {
      next = null
      // The range as it was: the whole index, or the part of it in use.
      if (r.was === undefined || geometry !== mesh.geometry) return
      geometry.drawRange.start = r.was
      geometry.drawRange.count = r.wasCount
      r.was = undefined
    }
  }
  const out = {get multi() { return !!ext },mode,attach}
  return out
}
