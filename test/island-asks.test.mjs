import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {pool} from '../src/island/pool.js'
import {asks} from '../src/island/asks.js'

const index = {grid:{i0:0,j0:0,cols:16,rows:8},bands:[1,2],files:{base:'base.bin',far:'far.bin'},tiles:[[0,0,'t0_0.bin'],[0,1,'t0_1.bin']]}
const regions = [{cells:[0,8,0,8]},{cells:[8,16,0,8]}]
const path = name => new URL('https://example.com/'+name)

test('what is asked of the workers ahead is what the page asks for later: each job is sent once',() => {
  for (const pads of [false,true]) for (const low of [false,true]) {
    const sent = [], shop = pool(8,8,() => ({postMessage(m) { sent.push(m) }}))
    // Made anew for each side, as if each wrote its own.
    const every = ask => [ask.far(regions,true),ask.base(),ask.far([regions[0]]),...index.tiles.map(e => ask.tile(e))]
    for (const m of every(asks({index,path,low,pads}))) shop.ahead(m)
    assert.equal(sent.length,5)
    for (const m of every(asks({index,path,low,pads}))) shop.run(m)
    assert.equal(sent.length,5,'none is asked twice')
    for (const m of sent) if (m.kind !== 'base') assert.equal(m.pads,pads,m.kind+' is padded as the page asks')
  }
})

test('the page writes none of those messages itself',() => {
  // Ahead and later both take them from asks.js: one written by hand beside
  // it could differ, and the worker would build the same thing twice.
  const source = readFileSync(new URL('../src/island/index.js',import.meta.url),'utf8')
  assert.doesNotMatch(source,/kind:\s*'(?:tile|far|base|solid)'/)
  const calls = [...source.matchAll(/shop\.(ahead|run)\(([\w.]+)/g)].map(m => [m[1],m[2]])
  for (const [how,what] of calls) assert(what.startsWith('ask.') || how === 'run' && what === 'message',how+' '+what)
  for (const kind of ['far','base','tile']) for (const how of ['ahead','run'])
    assert(calls.some(c => c[0] === how && c[1] === 'ask.'+kind),how+' '+kind)
})
