import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {streetView} from '../src/world/blocks/view.js'
import {watch} from '../src/world/bridge/visibility.js'

// A row of boxes along x, one part each: walls with flat backs that the
// street view culls by side, and parts it culls by view.
function row(n,gap) {
  const position = [], index = [], breaks = []
  for (let k = 0; k < n; k++) {
    const box = new T.BoxGeometry(8,40,8).translate(k*gap,20,0)
    const base = position.length/3
    position.push(...box.attributes.position.array)
    for (const i of box.index.array) index.push(base+i)
    breaks.push(index.length)
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position',new T.BufferAttribute(new Float32Array(position),3))
  g.setIndex(new T.BufferAttribute(new Uint32Array(index),1))
  return {mesh:new T.Mesh(g,new T.MeshBasicMaterial()),breaks:breaks.slice(0,-1)}
}

function camera(x,z,yaw) {
  const c = new T.PerspectiveCamera(50,1,.1,2000)
  c.position.set(x,10,z)
  c.rotation.set(0,yaw,0)
  c.updateMatrixWorld()
  return c
}

// The card's copy, as the renderer keeps it: the whole buffer when first
// drawn, then only the update ranges, if any were asked for.
function card(index) {
  let copy = null, version = -1, sent = 0
  return {
    draw() {
      if (!copy) {
        copy = index.array.slice()
        sent += copy.length
      } else if (index.version !== version) {
        const ranges = index.updateRanges
        if (!ranges.length) { copy.set(index.array); sent += copy.length }
        for (const {start,count} of ranges) {
          copy.set(index.array.subarray(start,start+count),start)
          sent += count
        }
        index.clearUpdateRanges()
      }
      version = index.version
    },
    check(g,what) {
      const n = g.drawRange.count === Infinity ? g.index.count : g.drawRange.count
      assert.deepEqual(copy.subarray(0,n),g.index.array.subarray(0,n),what)
    },
    get sent() { return sent }
  }
}

// A pan across the row and back while walking along it, some ticks with no
// frame drawn between.
const path = []
for (let k = 0; k < 120; k++) path.push([k*2-60,70,Math.sin(k/12)*1.2,k%5===2])

for (const [name,hook] of [
  ['street view',(ctx,{mesh,breaks}) => streetView(ctx)(mesh,[],breaks)],
  ['bridge',(ctx,{mesh}) => watch(ctx,mesh)]
]) test('the card\'s copy of a culled '+name+' index always matches what is drawn', () => {
  const ticks = [], parts = row(24,22), g = parts.mesh.geometry
  hook({tick:f => ticks.push(f)},parts)
  const gpu = card(g.index)
  gpu.draw()
  // What sending the whole drawn range at each changed draw would cost.
  let whole = gpu.sent, drawn = g.index.version
  for (const [x,z,yaw,skip] of path) {
    for (const f of ticks) f(0,0,camera(x,z,yaw))
    if (skip) continue
    if (g.index.version !== drawn) whole += g.drawRange.count
    drawn = g.index.version
    gpu.draw()
    gpu.check(g,'after a turn to '+[x,z,yaw.toFixed(2)])
  }
  assert.ok(g.index.version > 3,'the turns changed what is drawn')
  assert.ok(gpu.sent < whole,'sent '+gpu.sent+' of '+whole)
})
