import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import * as T from 'three'
import {landmarks} from '../src/island/landmarks/index.js'
import {LATE,late} from '../src/island/landmarks/late.js'
import {CHUNK} from '../src/island/perf/chunks.js'

const mesh = (triangles,material = 'trim') => {
  const geometry = new T.BufferGeometry().setAttribute('position',new T.BufferAttribute(new Float32Array(9),3))
  geometry.setIndex(new T.BufferAttribute(new Uint16Array(3*triangles),1))
  return {geometry,material}
}
// A page that hears whatever is asked of it.
const page = () => {
  const asked = []
  const ctx = new Proxy({},{get:(target,key) => { asked.push(String(key)); return () => ({}) }})
  return {ctx,asked}
}
// Every buffer of a near model, as it would be sent.
const buffers = near => near.flatMap(i => [['index',i.geometry.index],...Object.entries(i.geometry.attributes).sort(([a],[b]) => a < b ? -1 : 1)]
  .map(([name,a]) => ({name,type:a.array.constructor.name,size:a.itemSize,normalized:a.normalized,array:a.array})))

test('a landmark is built late only if it is listed, plain and small',() => {
  const [id] = LATE
  assert.equal(late(id,[mesh(10,'walls'),mesh(10)],100),true)
  assert.equal(late('no-such-landmark',[mesh(10)],100),false,'not listed: held from the start')
  assert.equal(late(id,[],100),false,'no near model to build')
  assert.equal(late(id,[mesh(10),new T.Group()],100),false,'an object of its own')
  assert.equal(late(id,[mesh(10),mesh(10,new T.MeshBasicMaterial())],100),false,'a material of its own')
  assert.equal(late(id,[mesh(10),mesh(10,() => new T.MeshBasicMaterial())],100),false,'a material made on the page')
  assert.equal(late(id,[mesh(10),mesh(100)],100),false,'a mesh the scenery\'s cutting would take')
  assert.equal(late(id,[mesh(99)],100),true)
  // Without an index, three vertices a triangle.
  const loose = {geometry:new T.BufferGeometry().setAttribute('position',new T.BufferAttribute(new Float32Array(9*100),3)),material:'trim'}
  assert.equal(late(id,[loose],100),false)
  assert.equal(late(id,[loose],101),true)
})

test('every landmark listed as late is one, as the island cuts its scenery',() => {
  const byId = new Map(landmarks.map(l => [l.id,l]))
  for (const id of LATE) {
    const l = byId.get(id)
    assert.ok(l,`${id}: in the registry`)
    assert.equal(late(id,l.build().near,CHUNK.triangles),true,`${id}: plain and small`)
  }
})

test('a late landmark built again is the same model, and asks nothing of the page',() => {
  for (const l of landmarks.filter(l => LATE.has(l.id))) {
    const first = l.build().near, {ctx,asked} = page()
    const again = l.build({ctx,again:true}).near
    assert.deepEqual(asked,[],`${l.id}: registers nothing a second time`)
    assert.deepEqual(again.map(i => [i.material,i.shadow ?? true]),first.map(i => [i.material,i.shadow ?? true]),`${l.id}: the same items`)
    const a = buffers(first), b = buffers(again)
    assert.deepEqual(b.map(({array,...rest}) => rest),a.map(({array,...rest}) => rest),`${l.id}: the same fields`)
    for (const [k,{name,array}] of a.entries())
      assert.ok(Buffer.from(array.buffer,array.byteOffset,array.byteLength).equals(Buffer.from(b[k].array.buffer,b[k].array.byteOffset,b[k].array.byteLength)),`${l.id}: ${name} to the byte`)
  }
})

test('the first build of a landmark still lights it',() => {
  const lit = landmarks.find(l => l.id === 'fifth-south'), {ctx,asked} = page()
  lit.build({ctx})
  assert.ok(asked.length > 0,'its glows are registered once, as the island loads')
})

test('the streamer builds a late landmark with its tile and counts it there',() => {
  const source = readFileSync(new URL('../src/island/index.js',import.meta.url),'utf8')
  // Its colliders come with the first build and are admitted with the tile, late or not.
  assert.match(source,/for \(const l of here\) for \(const c of l\.colliders\) admit\(tile,c\)/)
  assert.match(source,/for \(const l of standing\.get\(tile\.key\) \?\? \[\]\) for \(const c of l\.colliders\) admit\(tile,c\)/)
  // Counted in the tile's bytes, so in what the city holds and in what letting the tile go frees.
  assert.equal(source.match(/tile\.bytes \+= l\.bytes/g)?.length,1)
  // Taken down with the tile however far it had come: before `evict` returns early.
  const evict = source.slice(source.indexOf('function evict(tile) {'))
  const down = evict.indexOf('if (l.late) lower(l)'), early = evict.indexOf('return')
  assert.ok(down > 0 && down < early,'lowered before any return')
})
