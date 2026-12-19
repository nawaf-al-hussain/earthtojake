import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {outline,FAR_FULL,FAR_LINGER} from '../src/island/index.js'
import {asks} from '../src/island/asks.js'
import {keyOf} from '../src/island/pool.js'

test('a far region asks for its full outline when near and goes back to its boxes well past',() => {
  for (const low of [false,true]) {
    const near = low ? FAR_FULL.low : FAR_FULL.high
    assert.equal(outline(0,{state:null},low),'full')
    assert.equal(outline(near,{state:null},low),'full')
    assert.equal(outline(near+1,{state:null},low),null)
    for (const state of ['loading','shown']) {
      assert.equal(outline(near,{state},low),null,'asked for once')
      assert.equal(outline(near+FAR_LINGER,{state},low),null,'kept while lingering')
      assert.equal(outline(near+FAR_LINGER+1,{state},low),'boxes')
    }
    assert.equal(outline(near+FAR_LINGER+1,{state:null},low),null)
  }
})

test('boxes on their way back are asked for once, and not waited for by a region wanted in full again',() => {
  for (const low of [false,true]) {
    const near = low ? FAR_FULL.low : FAR_FULL.high, region = {state:'shown',back:{}}
    assert.equal(outline(near+FAR_LINGER+1,region,low),null,'asked already')
    assert.equal(outline(near+1,region,low),null,'between the two it goes back as it set out to')
    assert.equal(outline(near,region,low),'stay')
  }
})

// A region as the page keeps it, moved by outline(): what it asks a worker
// for comes after a wait, or never (lost). It holds its boxes or its full
// outline, never both for longer than the turn one takes the other's place
// in, and never neither.
test('whatever the player does and however long a worker takes, a region is always drawn, once',() => {
  let seed = 7
  const random = () => (seed = (seed*1103515245+12345) & 0x7fffffff)/0x7fffffff
  for (const low of [false,true]) {
    const near = low ? FAR_FULL.low : FAR_FULL.high
    let outlines = 0, swaps = 0, kept = 0
    for (let run = 0; run < 200; run++) {
      const region = {state:null,back:null,simple:true,full:false}, jobs = []
      let d = random()*2*near
      for (let step = 0; step < 300; step++) {
        d = Math.max(0,d+(random()-.5)*(run%2 ? 900 : 200))
        const turn = outline(d,region,low)
        if (turn === 'full') {
          region.state = 'loading'
          jobs.push({due:step+Math.floor(random()*6),lost:random() < .1,done(ok) {
            if (!ok) { if (region.state === 'loading') region.state = null; return }
            if (region.state !== 'loading') return
            region.full = true
            region.state = 'shown'
            region.simple = false
            outlines++
          }})
        } else if (turn === 'boxes') {
          if (!region.full) region.state = null
          else {
            const asked = region.back = {}
            jobs.push({due:step+Math.floor(random()*6),lost:random() < .1,done(ok) {
              if (region.back !== asked) return
              region.back = null
              if (!ok) return
              region.simple = true
              region.full = false
              region.state = null
              swaps++
            }})
          }
        } else if (turn === 'stay') { region.back = null; kept++ }
        for (let k = jobs.length-1; k >= 0; k--) if (jobs[k].due <= step) { const job = jobs.splice(k,1)[0]; job.done(!job.lost) }
        assert.notEqual(region.simple,region.full,'boxes or the full outline, one of them')
        assert.equal(region.full,region.state === 'shown','the outline stands for as long as the region says it is shown')
        if (region.back) assert.ok(region.full,'the outline stands while its boxes are on their way')
      }
    }
    assert.ok(outlines > 100 && swaps > 100 && kept > 0,'the regions went into full outline, back to boxes, and turned back on the way')
  }
})

const index = {grid:{i0:0,j0:0,cols:16,rows:8},bands:[1,2],files:{base:'base.bin',far:'far.bin'},tiles:[]}
const regions = [{cells:[0,8,0,8]},{cells:[8,16,0,8]}]

test('a region\'s boxes are asked for again alone and without the towers; the first ask is as it was',() => {
  const ask = asks({index,path:name => new URL('https://example.com/'+name),low:true,pads:true})
  const first = ask.far(regions,true), again = ask.far([regions[1]],true,false)
  assert.deepEqual(first,{kind:'far',url:'https://example.com/far.bin',grid:index.grid,bands:index.bands,pads:true,
    regions:[[0,8,0,8],[8,16,0,8]],simple:true,towers:true})
  assert.deepEqual(again,{kind:'far',url:first.url,grid:index.grid,bands:index.bands,pads:true,regions:[[8,16,0,8]],simple:true})
  assert.deepEqual(ask.far([regions[1]]),{kind:'far',url:first.url,grid:index.grid,bands:index.bands,pads:true,regions:[[8,16,0,8]]})
  // Never mistaken for what was asked ahead (pool.js).
  const keys = [first,again,ask.far([regions[1]]),ask.far([regions[1]],true)].map(m => keyOf(m))
  assert.equal(new Set(keys).size,4)
  // The worker builds each region by itself, and the towers only when asked.
  const worker = readFileSync(new URL('../src/island/worker.js',import.meta.url),'utf8')
  assert.match(worker,/if \(data\.towers\) send\(id,\{towers:towers\(far\)\},\{part:true\}\)/)
  assert.match(worker,/for \(const region of data\.regions\) \{\s*const r = buildFarCity\(far,data\.grid,data\.bands,region,feet,!!data\.simple\)/)
})

test('the streamer puts one drawing of a region on the card before it takes the other off, and counts both',() => {
  const source = readFileSync(new URL('../src/island/index.js',import.meta.url),'utf8')
  const body = name => {
    const from = source.indexOf('  function '+name+'(')
    assert.ok(from > 0,name)
    return source.slice(from,source.indexOf('\n  }\n',from))
  }
  // Into full outline: the outline is sent, then the boxes go.
  const plan = body('farPlan')
  const sent = plan.indexOf('ctx.send(region.full.userData.parts'), gone = plan.indexOf('unbox(region)')
  assert.ok(sent > 0 && gone > sent)
  // Back to boxes: they are made and sent, then the outline goes.
  const plain = body('plain'), box = body('box')
  const back = plain.indexOf('if (boxes) box(region,boxes)'), left = plain.indexOf('scene.remove(region.full)')
  assert.ok(back > 0 && left > back)
  assert.match(box,/ctx\.send\(region\.simple\.userData\.parts/)
  assert.match(plain,/ask\.far\(\[region\],true,false\)/)
  // Every byte of the far tier that comes or goes is counted.
  assert.equal(source.match(/farBytes \+= /g)?.length,2,'boxes and full outlines as they come')
  assert.equal(source.match(/farBytes -= /g)?.length,2,'and as they go')
  assert.match(body('unbox'),/farBytes -= region\.simple\.userData\.bytes/)
  assert.match(plain,/farBytes -= region\.full\.userData\.bytes/)
  // For room the city lets go of tiles and their layers only: a region in
  // full outline holds no boxes, so nothing would be saved.
  assert.doesNotMatch(body('trimTo'),/region/)
})
