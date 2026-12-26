import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import * as made from '../src/budget.js'
import {MB,BUILDER,EACH,SHORT,lightTier,memoryOf,crew,budget} from '../src/budget.js'

const read = f => readFileSync(new URL(f,import.meta.url),'utf8')

test('a device counts on the memory it tells, between 2 GB and its tier\'s figure, and an iPhone or iPad on little',() => {
  assert.equal(memoryOf(),8,'the full tier')
  assert.equal(memoryOf({low:true}),4,'the light tier')
  assert.equal(memoryOf({low:true,coarse:true,gpu:'mali'}),4,'a phone that tells nothing')
  // What a browser tells: no less than 2, no more than the tier's figure.
  for (const [memory,light,full] of [[undefined,4,8],[.25,2,2],[.5,2,2],[1,2,2],[2,2,2],[4,4,4],[8,4,8],[32,4,8]]) {
    assert.equal(memoryOf({low:true,coarse:true,memory,gpu:'adreno'}),light,'a phone that tells '+memory)
    assert.equal(memoryOf({low:true,memory}),light,'a computer on the light tier that tells '+memory)
    assert.equal(memoryOf({memory}),full,'the full tier, told '+memory)
  }
  assert.match(read('../src/graphics.js'),/const low=proof\?params\.has\('low'\):lightTier\(\{coarse,memory:navigator\.deviceMemory,mode\}\)/)
  // The light tier: held in the hand, 4 GB or less told, or Low chosen.
  assert.equal(lightTier(),false)
  assert.equal(lightTier({memory:8,mode:'auto'}),false)
  assert.equal(lightTier({mode:'high'}),false)
  assert.equal(lightTier({coarse:true,memory:8}),true)
  assert.equal(lightTier({memory:4}),true)
  assert.equal(lightTier({memory:.5}),true)
  assert.equal(lightTier({memory:8,mode:'low'}),true)
  assert.equal(lightTier({memory:undefined}),false,'a browser that tells nothing')
  // An iPhone or iPad, whatever it told. A Mac is an Apple card too, and no phone.
  assert.equal(memoryOf({low:true,coarse:true,gpu:'apple'}),2.2)
  assert.equal(memoryOf({low:true,coarse:true,memory:8,gpu:'apple'}),2.2)
  assert.equal(memoryOf({coarse:true,gpu:'apple'}),2.2)
  assert.equal(memoryOf({gpu:'apple'}),8)
  assert.equal(memoryOf({low:true,gpu:'apple'}),4)
})

test('the budget is so many bytes a GB, and everything sized by the device follows from it',() => {
  assert.equal(EACH,230*MB)
  assert.equal(BUILDER,160*MB)
  const of = given => { const b = budget({cores:8,...given}); return [b.bytes/MB,b.builders,b.card/MB,b.sheets,b.ahead] }
  assert.deepEqual(of({}),[1840,3,1360,1,true],'a computer')
  assert.deepEqual(of({low:true}),[920,2,600,1,true],'the light tier')
  assert.deepEqual(of({low:true,coarse:true,gpu:'adreno'}),[920,2,600,1,true],'a phone')
  assert.deepEqual(of({low:true,coarse:true,memory:8,gpu:'mali'}),[920,2,600,1,true],'a phone that tells 8 GB')
  assert.deepEqual(of({low:true,coarse:true,memory:2,gpu:'mali'}),[460,1,300,.5,false],'a phone that tells 2 GB')
  assert.deepEqual(of({low:true,memory:2}),[460,1,300,.5,false],'a computer that tells 2 GB')
  assert.deepEqual(of({low:true,coarse:true,gpu:'apple'}),[506,1,346,.5,false],'an iPhone or iPad')
  // The same from every field: no device has a line of its own.
  for (const low of [false,true]) for (const coarse of [false,true]) for (const gpu of ['apple','adreno',''])
    for (const cores of [undefined,1,2,4,8,16]) {
      const b = budget({low,coarse,cores,gpu}), who = JSON.stringify({low,coarse,cores,gpu})
      assert.equal(b.bytes,Math.round(memoryOf({low,coarse,gpu})*EACH),who)
      assert.equal(b.card,b.bytes-b.builders*BUILDER,who)
      assert(b.builders >= 1 && b.builders <= crew({low,cores}).most,who)
      assert(b.card > 0 && b.card < b.bytes,who)
      assert.equal(b.waiting,b.bytes/32,who)
      assert.equal(b.ahead,b.bytes >= SHORT,who)
      assert.equal(b.sheets === 1,b.bytes >= SHORT,who)
      assert.equal(b.asked,false)
      assert(Object.isFrozen(b))
    }
  assert.deepEqual(Object.keys(budget()).sort(),['ahead','asked','builders','bytes','card','sheets','waiting'])
  // Fewer bytes than a builder holds leave the card none: the city then
  // holds only what it must.
  assert.equal(budget({ask:115}).card,0)
})

test('more memory is never less of anything',() => {
  let last = null
  for (const mb of [100,200,230,256,460,511,512,700,920,1024,1840,4000]) {
    const b = budget({cores:8,ask:mb})
    if (last) for (const k of ['bytes','builders','card','waiting','sheets']) assert(b[k] >= last[k],k+' at '+mb)
    last = b
  }
  // Sheets halve with each halving under what a device is short below.
  assert.deepEqual([1024,512,511,256,255,128,64].map(mb => budget({ask:mb}).sheets),[1,1,.5,.5,.25,.25,.125])
})

test('the builders a device starts are one fewer than its cores, and no more than its budget keeps',() => {
  assert.deepEqual(crew({cores:8}),{most:3,first:3})
  assert.deepEqual(crew({cores:3}),{most:2,first:2})
  assert.deepEqual(crew({cores:1}),{most:1,first:1})
  assert.deepEqual(crew({low:true,cores:8}),{most:2,first:1},'the light tier loads with one')
  assert.deepEqual(crew({low:true,cores:2}),{most:1,first:1})
  assert.deepEqual(crew(),{most:1,first:1},'cores untold count as two')
  // Two cores leave a phone one builder whatever its budget keeps.
  assert.equal(budget({low:true,coarse:true,cores:2}).builders,1)
  // One builder for each 2 GB's worth.
  assert.deepEqual([459,460,919,920,1379,1380,5000].map(mb => budget({cores:16,ask:mb}).builders),[1,1,1,2,2,3,3])
  assert.equal(budget({low:true,cores:16,ask:5000}).builders,2)
})

test('?budget asks for its megabytes whatever the device says',() => {
  const iphone = {low:true,coarse:true,cores:6,gpu:'apple'}
  const half = budget({...iphone,ask:'150'})
  assert.deepEqual([half.bytes,half.asked,half.builders,half.sheets],[150*MB,true,1,.25])
  assert.equal(budget({...iphone,ask:225}).bytes,225*MB)
  const more = budget({...iphone,ask:'920'})
  assert.deepEqual({...more,asked:false},{...budget({low:true,coarse:true,cores:6})})
  for (const ask of [null,undefined,'','0','-5','lots'])
    assert.deepEqual(budget({...iphone,ask}),budget(iphone),'nothing asked: '+ask)
})

// What the pages before went through is never asked: a device holds the
// same on every visit, after a page the browser ended, a lost graphics
// context or a reload as on the first.
test('nothing a page went through makes the pages after it hold less',() => {
  const iphone = {low:true,coarse:true,cores:6,gpu:'apple'}
  for (const past of [{step:1},{step:2},{died:1},{died:2},{ended:2},{lost:true},{returned:{run:true}},{arm:0},{pick:'0'}])
    assert.deepEqual(budget({...iphone,...past}),budget(iphone),JSON.stringify(past))
  // The budget keeps no note in the browser, reads none and draws no lot.
  assert.deepEqual(Object.keys(made).sort(),['BUILDER','EACH','MB','SHORT','budget','crew','lightTier','memoryOf'])
  const page = ['../src/budget.js','../src/main.js','../src/island/spare.js','../src/island/reach.js'].map(read).join('\n')
  assert.doesNotMatch(page,/swing-budget|history\(\(\)=>localStorage|past\?\.(step|played)/)
  assert.doesNotMatch(read('../src/budget.js'),/localStorage|Math\.random|screen/)
})

test('the page reads the device\'s budget once and each thing it sizes reads it from there',() => {
  const main = read('../src/main.js'), city = read('../src/island/index.js')
  assert.equal(main.match(/budget\(\{/g)?.length,1,'made once')
  assert.match(main,/const means=budget\(\{low,coarse:touch,memory:navigator\.deviceMemory,cores:navigator\.hardwareConcurrency,gpu:apple\?'apple':'',ask:params\.get\('budget'\)\}\)/)
  // The card's part goes to the streamed city, which counts what else is there.
  assert.match(main,/ctx\.card=proof&&!means\.asked\?null:means\.card/)
  // The builders in play, the answers that wait, the sheets and the sounds.
  assert.match(main,/ctx\.builders=params\.has\('single'\)\?params\.get\('single'\)!=='0'\?1:Infinity:means\.builders/)
  assert.match(city,/let regrow = low \? regrowth\(shop,GROW_AFTER,ctx\.builders \?\? Infinity,stayed\) : null/)
  assert.match(city,/const waits = ctx\.budget\.waiting\n\s*const inbox = gate\(waits\)\n\s*const bases = gate\(waits\/2,inbox\)/)
  assert.match(main,/\n  sheets\.atMost\(means\.sheets\)\n\s*const ctx=makeStage\(/,'said in every city, before the stage paints its own')
  assert.match(main,/if\(!proof&&means\.ahead\)sound\.ahead\(\)/)
  assert.equal(main.match(/sound\.ahead\(\)/g).length,1)
  assert.match(city,/const \{most,first\} = crew\(/)
  // Nothing is sized by a device's name, a lot drawn or a lever of its own.
  for (const gone of [/ctx\.(single|keep|tight|still|frees)\b/,/means\.(kind|arm|bare|silent|scale|own|workers)\b/,/armOf|TRIAL|ARMS|CLASSES/])
    assert.doesNotMatch(main+city,gone)
  assert.match(main,/gfx\.pace\(ctx\.renderer,\(\)=>\{resize=true\},\(\)=>ctx\.island\?\.pending>0\)/)
})

// The page's address bar is rewritten through the browser's own history
// (an invitation's link, a room left): a module bound to that name, or to
// another of the browser's the page uses, would take its place unseen.
test('the page binds none of the browser\'s own names it calls',() => {
  const main = readFileSync(new URL('../src/main.js',import.meta.url),'utf8')
  const bound = new Set()
  for (const [,names] of main.matchAll(/^import\s*\{([^}]*)\}\s*from/gm))
    for (const name of names.split(',')) bound.add(name.trim().split(/\s+as\s+/).pop())
  for (const [,name] of main.matchAll(/^import\s+(?:\*\s+as\s+)?(\w+)[\s,]/gm)) bound.add(name)
  assert.ok(bound.has('budget'))
  for (const name of ['history','location','navigator','document','window','localStorage','sessionStorage','performance','screen','fetch'])
    assert.ok(!bound.has(name),name)
  assert.match(main,/\nif\(invite\)history\.replaceState\(history\.state,/)
})
