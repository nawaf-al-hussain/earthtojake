import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import * as made from '../src/budget.js'
import {MB,BUILDER,CLASSES,classOf,crew,budget} from '../src/budget.js'

const PHONE = [440,956], TABLET = [820,1180], DESK = [1920,1080]

// What each device held before there was a budget, as the page worked it
// out then: the city's room from the tier, the pointer and the memory told,
// the workers from the tier and the cores, and one worker in play on an
// Apple card behind a touch screen.
const before = ({low,coarse,memory,apple,cores}) => {
  const hired = Math.max(1,Math.min(low ? 2 : 3,(cores || 2)-1))
  return {
    room:(!low ? 700 : !coarse ? 400 : memory <= 4 ? 260 : 300)*MB,
    hired,first:low ? 1 : hired,
    play:low && apple && coarse ? 1 : hired
  }
}

test('with nothing asked, every device holds what it did',() => {
  let seen = 0
  for (const low of [false,true]) for (const coarse of [false,true]) for (const apple of [false,true])
    for (const memory of [undefined,.5,2,4,8]) for (const cores of [undefined,1,2,4,6,8,16]) for (const screen of [PHONE,TABLET,DESK]) {
      // An Apple card's browser tells no memory.
      if (apple && memory !== undefined) continue
      const was = before({low,coarse,memory,apple,cores})
      const b = budget({low,coarse,memory,cores,gpu:apple ? 'apple' : 'adreno',screen}), hired = crew({low,cores})
      const who = JSON.stringify({low,coarse,apple,memory,cores,screen})
      assert.equal(b.bytes,was.room,who)
      assert.deepEqual(hired,{most:was.hired,first:was.first},who)
      assert.equal(b.workers,was.play,who)
      assert.equal(b.scale,1,who)
      assert.equal(b.asked,false)
      assert.deepEqual(b.own,{bytes:was.room,workers:Math.min(was.play,was.hired)},who)
      seen++
    }
  assert(seen > 300)
})

test('each class by name: its bytes, its builders and what tells it apart',() => {
  const of = given => { const b = budget({cores:8,...given}); return [b.kind,b.bytes/MB,b.workers] }
  assert.deepEqual(of({}),['full',700,3],'a computer')
  assert.deepEqual(of({memory:8,screen:DESK}),['full',700,3])
  assert.deepEqual(of({memory:32,screen:DESK}),['full',700,3],'more memory told is no more held')
  assert.deepEqual(of({low:true,memory:4}),['light',400,2],'a computer of 4 GB')
  assert.deepEqual(of({low:true,memory:8}),['light',400,2],'or one on Low, or back from a lost context')
  assert.deepEqual(of({low:true,coarse:true,memory:8,gpu:'adreno',screen:PHONE}),['phone',300,2])
  assert.deepEqual(of({low:true,coarse:true,gpu:'mali',screen:PHONE}),['phone',300,2],'a phone that tells no memory')
  assert.deepEqual(of({low:true,coarse:true,memory:4,gpu:'mali',screen:PHONE}),['small',260,2])
  assert.deepEqual(of({low:true,coarse:true,memory:2,gpu:'powervr',screen:TABLET}),['small',260,2])
  assert.deepEqual(of({low:true,coarse:true,gpu:'apple',screen:PHONE}),['iphone',300,1])
  assert.deepEqual(of({low:true,coarse:true,gpu:'apple',screen:TABLET}),['ipad',300,1])
  assert.deepEqual(of({low:true,coarse:true,gpu:'apple'}),['iphone',300,1],'no screen told')
  // A Mac is an Apple card too, and no phone.
  assert.deepEqual(of({gpu:'apple',screen:DESK}),['full',700,3])
  assert.deepEqual(of({low:true,gpu:'apple',screen:DESK}),['light',400,2])
  assert.deepEqual(Object.keys(CLASSES).sort(),['full','ipad','iphone','light','phone','small'])
  for (const kind of Object.keys(CLASSES)) assert(CLASSES[kind].city > 0 && CLASSES[kind].builders >= 1)
  assert.equal(classOf(),'full')
})

test('the builders a device starts are one fewer than its cores, and no more than its class keeps',() => {
  assert.deepEqual(crew({cores:8}),{most:3,first:3})
  assert.deepEqual(crew({cores:3}),{most:2,first:2})
  assert.deepEqual(crew({cores:1}),{most:1,first:1})
  assert.deepEqual(crew({low:true,cores:8}),{most:2,first:1},'the light tier loads with one')
  assert.deepEqual(crew({low:true,cores:2}),{most:1,first:1})
  assert.deepEqual(crew(),{most:1,first:1},'cores untold count as two')
  // Two cores leave a phone one builder whatever its class keeps.
  assert.equal(budget({low:true,coarse:true,memory:8,cores:2}).workers,1)
  assert.equal(BUILDER,160*MB)
})

test('?budget asks for its megabytes whatever the class says',() => {
  const iphone = {low:true,coarse:true,cores:6,gpu:'apple',screen:PHONE}
  const half = budget({...iphone,ask:'150'})
  assert.equal(half.bytes,150*MB)
  assert.equal(half.scale,.5)
  assert.equal(half.asked,true)
  assert.equal(half.own.bytes,300*MB)
  assert.equal(budget({...iphone,ask:225}).bytes,225*MB)
  // More than its class holds: more room, and no more builders than its class keeps.
  const more = budget({...iphone,ask:'900'})
  assert.deepEqual([more.bytes,more.scale,more.workers],[900*MB,3,1])
  assert.equal(budget({low:true,coarse:true,memory:8,cores:8,ask:'900'}).workers,2)
  // Fewer bytes on a phone with two builders leave it one.
  assert.equal(budget({low:true,coarse:true,memory:8,cores:8,ask:'299'}).workers,1)
  assert.equal(budget({low:true,coarse:true,memory:8,cores:8,ask:'300'}).workers,2)
  for (const ask of [null,undefined,'','0','-5','lots'])
    assert.deepEqual(budget({...iphone,ask}),budget(iphone),'nothing asked: '+ask)
})

// What the pages before went through is never asked: a device holds what
// its class does on every visit, after a page the browser ended, a lost
// graphics context or a reload as on the first.
test('nothing a page went through makes the pages after it hold less',() => {
  const iphone = {low:true,coarse:true,cores:6,gpu:'apple',screen:PHONE}
  for (const past of [{step:1},{step:2},{died:1},{died:2},{ended:2},{lost:true},{returned:{run:true}}])
    assert.deepEqual(budget({...iphone,...past}),budget(iphone),JSON.stringify(past))
  // The budget keeps no note in the browser, and reads none.
  assert.deepEqual(Object.keys(made).sort(),['BUILDER','CLASSES','MB','budget','classOf','crew'])
  const page = ['../src/budget.js','../src/main.js','../src/island/spare.js','../src/island/reach.js']
    .map(f => readFileSync(new URL(f,import.meta.url),'utf8')).join('\n')
  assert.doesNotMatch(page,/swing-budget|history\(\(\)=>localStorage|past\?\.(step|played)/)
})

test('the page reads the device\'s budget once and the city reads it from there',() => {
  const main = readFileSync(new URL('../src/main.js',import.meta.url),'utf8')
  assert.equal(main.match(/budget\(\{/g)?.length,1,'made once')
  assert.match(main,/ctx\.room=params\.has\('room'\)\?Number\(params\.get\('room'\)\)\*1048576:proof&&!means\.asked\?0:means\.bytes/)
  assert.match(main,/ctx\.builders=params\.has\('single'\)\?params\.get\('single'\)!=='0'\?1:Infinity:means\.workers/)
  const city = readFileSync(new URL('../src/island/index.js',import.meta.url),'utf8')
  assert.match(city,/regrowth\(shop,GROW_AFTER,ctx\.builders \?\? Infinity,stayed\)/)
  assert.match(city,/const \{most,first\} = crew\(/)
  assert.doesNotMatch(main+city,/ctx\.single/)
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
