import test from 'node:test'
import assert from 'node:assert/strict'
import {landmarks} from '../src/island/landmarks/index.js'
import {Batch} from '../src/world/batch.js'

// A page that hears whatever is asked of it.
const page = () => new Proxy({},{get:() => () => ({})})
// These stand on the island's own ground or put themselves in its scene: not built here.
const PLACED = new Set(['east-river-crossings','one-wtc','woolworth','wall-40','pine-70','park-lawns','viaduct-median'])
// Every buffer of a model, as it would be sent.
const buffers = items => (items ?? []).filter(i => i.geometry).flatMap(i => [['index',i.geometry.index],...Object.entries(i.geometry.attributes).sort(([a],[b]) => a < b ? -1 : 1)]
  .filter(([,a]) => a).map(([name,a]) => ({name,type:a.array.constructor.name,size:a.itemSize,normalized:a.normalized,bytes:Buffer.from(a.array.buffer,a.array.byteOffset,a.array.byteLength)})))

test('a landmark drawn on batches made for the last time is the model it was, and can be built again',() => {
  const geometry = Batch.prototype.geometry
  let lasts = 0, built = 0
  for (const l of landmarks.filter(l => !PLACED.has(l.id))) {
    // As it was: every batch keeps its chunks.
    Batch.prototype.geometry = function () { return geometry.call(this) }
    let was
    try { was = l.build({ctx:page()}) } finally { Batch.prototype.geometry = geometry }
    Batch.prototype.geometry = function (last) { if (last) lasts++; return geometry.call(this,last) }
    let now, again
    try { now = l.build({ctx:page()}); again = l.build({ctx:page()}) } finally { Batch.prototype.geometry = geometry }
    for (const part of ['near','far']) for (const r of [now,again]) {
      const a = buffers(was[part]), b = buffers(r[part])
      assert.deepEqual(b.map(({bytes,...rest}) => rest),a.map(({bytes,...rest}) => rest),`${l.id}: the same fields, ${part}`)
      for (const [k,{name,bytes}] of a.entries()) {
        assert.ok(bytes.length > 0 || name === 'index',`${l.id}: ${part} ${name} is not empty`)
        assert.ok(bytes.equals(b[k].bytes),`${l.id}: ${part} ${name} to the byte`)
      }
    }
    assert.deepEqual(now.colliders,was.colliders,`${l.id}: the same colliders`)
    built++
  }
  assert.ok(built >= 44,'every landmark that needs no island under it')
  assert.ok(lasts >= 2*built,'each gives its chunks back, both times')
})
