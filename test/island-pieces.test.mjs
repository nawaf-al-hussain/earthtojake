// A tile's layer with more vertices than an index of 16 bits can name is
// sent to an Apple card in pieces that each can (perf/chunks.js, pieces):
// every square must draw the same triangles from the same values, and stay
// with the ground it is judged in reach by.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,readdirSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {decodeTile} from '../src/island/format.js'
import {buildTile} from '../src/island/build.js'
import {planFile} from '../src/island/planFile.js'
import {pieces,SQUARE,CELL} from '../src/island/perf/chunks.js'

const dir = new URL('../data/island/',import.meta.url)
const index = JSON.parse(readFileSync(new URL('index.json',dir)))
const bytes = readFileSync(new URL('plan.json',dir)), plan = planFile(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength))
const tile = (i,j) => {
  const f = readdirSync(dir).find(n => n.startsWith(`t${i}_${j}-`))
  const u = gunzipSync(readFileSync(new URL(f,dir)))
  return decodeTile(u.buffer.slice(u.byteOffset,u.byteOffset+u.byteLength))
}
const held = g => Object.values(g.attributes).reduce((n,a) => n+a.array.byteLength,g.index.array.byteLength)

test('a tile\'s large layers draw every square the same from pieces with 16-bit indices', () => {
  let cut = 0, before = 0, after = 0, squares = 0
  for (const [i,j] of [[0,0],[-1,0]]) for (const detail of ['mid','fine']) {
    for (const l of buildTile(tile(i,j),index.bands,{detail,plan:plan.near(i,j)}).layers) {
      const out = pieces(l), g = l.geometry
      if (g.attributes.position.count < 65535 || !l.cells) { assert.deepEqual(out,[l]); continue }
      assert.ok(out.length > 1,`${i},${j} ${l.name}`)
      cut++
      before += held(g)
      const c = l.cells, judge = l.judge ?? 0, owner = new Map()
      const ground = (s,k) => judge ? Math.floor(s[k+10]*CELL/judge)+','+Math.floor(s[k+11]*CELL/judge) : k
      let k = 0
      for (const [p,piece] of out.entries()) {
        const h = piece.geometry, corners = h.index.array, s = piece.cells
        after += held(h)
        assert.ok(corners instanceof Uint16Array && h.attributes.position.count < 65535)
        assert.ok(corners.every(v => v < 65534),'no corner is the strip\'s end')
        assert.equal(piece.name,l.name)
        assert.equal(piece.reach,l.reach)
        assert.equal(piece.judge,l.judge)
        for (let q = 0; q < s.length; q += SQUARE, k += SQUARE) {
          // The square's numbers but where its run starts.
          for (let n = 1; n < SQUARE; n++) assert.ok(Object.is(s[q+n],c[k+n]))
          const key = ground(c,k)
          if (owner.has(key)) assert.equal(owner.get(key),p,'a ground is in one piece')
          owner.set(key,p)
          // Its triangles, corner by corner, every field to the bit.
          for (let t = 0; t < c[k+1]; t++) {
            const now = corners[s[q]+t], was = g.index.array[c[k]+t]
            for (const [name,a] of Object.entries(g.attributes)) {
              const b = h.attributes[name].array, n = a.itemSize
              for (let e = 0; e < n; e++) if (!Object.is(b[now*n+e],a.array[was*n+e])) assert.fail(`${name} of square ${k/SQUARE}`)
            }
          }
          squares++
        }
      }
      assert.equal(k,c.length,'every square, in order')
    }
  }
  assert.ok(cut >= 4 && squares > 100)
  // The index's half, less the few vertices two pieces both need.
  assert.ok(after < before*.96,`${after} of ${before}`)
})

test('a layer is left whole where it is small, has no squares, or one ground fills a piece', () => {
  const l = buildTile(tile(0,0),index.bands,{detail:'fine',plan:plan.near(0,0)}).layers.find(l => l.cells && l.geometry.attributes.position.count > 65535)
  assert.deepEqual(pieces({...l,cells:null}),[{...l,cells:null}])
  const one = {...l,judge:1e6}
  assert.deepEqual(pieces(one),[one])
  assert.equal(pieces(l,1e7).length,1)
})
