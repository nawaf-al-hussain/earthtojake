import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {readPlan} from '../src/island/plan.js'
import {planFile} from '../src/island/planFile.js'
import {streetPlan,byTile} from '../src/island/road/page.js'
import {faces,kerbOf} from '../src/island/road/posts.js'
import {planIndex} from '../src/island/facade/blocks.js'
import {TILE} from '../src/island/format.js'

const bytes = readFileSync(new URL('../data/island/plan.json',import.meta.url))
const buffer = b => b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength)
const whole = readPlan(JSON.parse(bytes.toString('utf8')))
whole.byTile = byTile(whole)
whole.index = planIndex(whole)
const file = planFile(buffer(bytes))
// Every tile a row of the plan lies in, and the empty ones round them.
const tiles = new Set()
const mark = (x,z) => { for (const di of [-1,0,1]) for (const dj of [-1,0,1]) tiles.add((Math.floor(x/TILE)+di)+','+(Math.floor(z/TILE)+dj)) }
for (const j of whole.junctions) mark(j.x,j.z)
for (const e of whole.edges) mark(e.x,e.z)
for (const b of whole.blocks) for (let k = 0; k < b.outline.length; k += 2) mark(b.outline[k],b.outline[k+1])
const each = fn => { for (const key of tiles) { const [i,j] = key.split(',').map(Number); fn(i,j,[i*TILE,j*TILE,(i+1)*TILE,(j+1)*TILE]) } }
// A plan whose tables fail on a row that is not there, where the whole
// plan would have answered.
const strict = plan => {
  const table = name => new Proxy(plan[name],{get(rows,k) {
    if (typeof k === 'string' && /^\d+$/.test(k) && +k < whole[name].length && !(k in rows)) throw new Error(`${name}[${k}] is read and is not in the tile's plan`)
    return rows[k]
  }})
  return {...plan,streets:table('streets'),junctions:table('junctions'),blocks:table('blocks')}
}

test('a tile\'s plan gives its streets, junctions and faces as the whole plan does', () => {
  let segments = 0, junctions = 0, edges = 0
  each((i,j,bounds) => {
    const near = strict(file.near(i,j))
    const a = streetPlan(whole,bounds), b = streetPlan(near,bounds)
    assert.deepEqual(b.segments,a.segments,`segments of ${i},${j}`)
    assert.deepEqual(b.junctions,a.junctions,`junctions of ${i},${j}`)
    for (const g of a.segments) for (const end of [0,1]) assert.deepEqual(b.at(b.segments[a.segments.indexOf(g)],end),a.at(g,end))
    const fa = faces(whole,bounds,a.segments), fb = faces(near,bounds,b.segments)
    assert.deepEqual(fb,fa,`faces of ${i},${j}`)
    // Each face's pavement, from its street in the tile's plan.
    assert.deepEqual(fb.map(kerbOf(near)),fa.map(kerbOf(whole)))
    assert.deepEqual(fb.map(e => near.streets[e.street]?.cls),fa.map(e => whole.streets[e.street]?.cls))
    segments += a.segments.length; junctions += a.junctions.length; edges += fa.length
  })
  // Every street is some tile's own, and every junction and face some tile's.
  assert.equal(segments,whole.streets.length)
  assert.equal(junctions,whole.junctions.length)
  assert.ok(edges >= whole.edges.length)
})

test('a tile\'s plan finds the block at a point as the whole plan does', () => {
  let found = 0
  each((i,j) => {
    const near = strict(file.near(i,j))
    for (let x = i*TILE+7; x < (i+1)*TILE; x += 31) for (let z = j*TILE+5; z < (j+1)*TILE; z += 29) {
      const k = whole.index.at(x,z)
      assert.equal(near.index.at(x,z),k)
      if (k < 0) continue
      found++
      assert.deepEqual(near.blocks[k].outline,whole.blocks[k].outline)
      assert.deepEqual(near.blocks[k].faces,whole.blocks[k].faces)
    }
  })
  assert.ok(found > 10000,String(found))
  // A block's corners are its own, whichever tile asks.
  const near = file.near(0,0)
  for (const [k,block] of whole.blocks.entries()) if (k%7 === 0) assert.equal(near.index.at(block.faces[0].x,block.faces[0].z),whole.index.at(block.faces[0].x,block.faces[0].z))
})

test('a tile\'s plan holds the rows of its tile and no others', () => {
  const near = file.near(0,0)
  const held = list => Object.keys(list).length
  assert.ok(held(near.streets) > 0 && held(near.streets) < 400,String(held(near.streets)))
  assert.ok(held(near.junctions) > 0 && held(near.junctions) < 200)
  assert.ok(near.edges.length > 0 && near.edges.every(e => Math.floor(e.x/TILE) === 0 && Math.floor(e.z/TILE) === 0))
  assert.deepEqual(near.edges,whole.edges.filter(e => Math.floor(e.x/TILE) === 0 && Math.floor(e.z/TILE) === 0))
  for (const [key,list] of whole.byTile) assert.deepEqual(near.byTile.get(key),list)
  assert.deepEqual(near.byTile.get('9999,9999'),[])
  // The waterfront's rows are the file's.
  assert.deepEqual(file.shore,whole.shore)
  assert.deepEqual(file.piers,whole.piers)
})

test('a plan file is read whatever its spacing, and a broken one is refused', () => {
  const json = {version:3,note:'a [note] with "quotes", a \\ and a }',
    streets:{fields:[],rows:[[0,1,10,0,1,1,0,0,0,0,[10,10,90,10],0,'A [ST] "ONE"',2],[1,0,10,0,1,1,0,0,0,0,[300,10,390,10],0,'B\\ ST',2]]},
    junctions:{fields:[],rows:[[10,10,0,0,[0,1],[0,3.14],[]],[90,10,0,0,[0,1],[3.14,0],[]]]},
    blocks:{fields:[],faceFields:[],rows:[[[0,20,100,20,100,80,0,80],[[50,20,0,100,'N',0]]]]},
    shore:{rows:[]},piers:{rows:[]},parks:{rows:[]},zones:{rows:[]}}
  const of = text => planFile(buffer(Buffer.from(text)))
  for (const text of [JSON.stringify(json),JSON.stringify(json,null,2),'\ufeff'+JSON.stringify(json,null,'\t')]) {
    const near = of(text).near(0,0), plan = readPlan(json)
    assert.deepEqual(near.streets,plan.streets)
    assert.deepEqual(near.junctions,plan.junctions)
    assert.deepEqual(near.edges,plan.edges)
    assert.equal(near.index.at(50,50),0)
    assert.equal(near.index.at(50,90),-1)
    assert.deepEqual(near.byStreet.get(0),plan.edges)
    assert.deepEqual(near.byStreet.get(1),[])
    assert.deepEqual(of(text).near(1,0).byTile.get('1,0'),[1])
  }
  const text = JSON.stringify(json)
  assert.throws(() => of(text.slice(0,-40)))
  assert.throws(() => of(text.slice(0,300)))
  assert.throws(() => of(text.replace('"version":3','"version":2')),/version 2/)
  assert.throws(() => of(text.replace('[10,10,90,10]','[10,10,90,10')))
  assert.throws(() => of(JSON.stringify({...json,blocks:undefined})))
  assert.throws(() => of(''))
})
