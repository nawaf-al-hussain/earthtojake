import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {BAND,PRIOR,SCENE,sizes,worth,spend,account,roomOf} from '../src/island/reach.js'
import {budget} from '../src/budget.js'

const MB = 1048576
// The light tier's rings: tiles to 460 m, a mid layer seen to 238 m and a
// fine one to 198 m.
const rings = {near:200,reach:460,sight:{mid:238,fine:198}}
const part = (kind,name,d,mb,held = false) =>
  ({key:kind+' '+name,kind,d,bytes:mb*MB,held,worth:worth(kind,d,rings),must:kind === 'base' && d <= rings.near})

test('a part is worth more the nearer and the more seen it is',() => {
  const order = [['base',0],['base',200],['base',201],['base',460],['base',500],['mid',0],['fine',0],['mid',100],['fine',100],
    ['mid',238],['fine',198],['mid',239],['fine',199],['fine',240],['mid',300],['mid',340]]
  const worths = order.map(([kind,d]) => worth(kind,d,rings))
  for (let k = 1; k < worths.length; k++) assert(worths[k] >= worths[k-1],order[k].join(' ')+' after '+order[k-1].join(' '))
  // Every tile in the near ring alike, ahead of all else.
  assert.equal(worth('base',0,rings),worth('base',200,rings))
  assert(worth('base',200,rings) < worth('base',201,rings))
  // Any tile before any layer, and any layer in sight before one out of it.
  assert(worth('base',500,rings) < worth('fine',0,rings))
  assert(worth('mid',238,rings) < worth('fine',199,rings))
  // On one tile the finest layers go first.
  for (const d of [0,1,60,150,198]) assert(worth('fine',d,rings) > worth('mid',d,rings),String(d))
  // A wider ring keeps tiles ahead of layers.
  assert(worth('base',5000,{...rings,reach:920}) < 1)
})

test('with room for all of it every part is asked for or kept',() => {
  const parts = [part('base','a',0,2,true),part('base','b',300,2),part('mid','a',0,4,true),part('fine','a',0,20),part('mid','b',290,4)]
  const {verdict,spent,back} = spend(parts,300*MB,{fixed:60*MB})
  assert.deepEqual(Object.fromEntries(verdict),{'base a':'keep','base b':'ask','mid a':'keep','fine a':'ask','mid b':'ask'})
  assert.equal(spent,92*MB)
  assert.deepEqual(back,{})
})

test('short of room it stops where the bytes would pass the budget, the least worth first',() => {
  // Two tiles in the near ring, two past it, their layers, and a mid layer
  // asked for ahead of its first pixel.
  const city = () => [part('base','a',0,2),part('base','b',150,2),part('base','c',250,2),part('base','d',440,2),
    part('mid','a',0,5),part('fine','a',0,25),part('mid','b',150,5),part('fine','b',150,25),part('mid','c',250,5),part('mid','d',290,5)]
  const asked = limit => [...spend(city(),limit*MB,{band:0}).verdict].filter(([,v]) => v === 'ask').map(([k]) => k)
  const all = city().map(p => p.key)
  const without = (...gone) => all.filter(k => !gone.includes(k))
  assert.deepEqual(asked(78).sort(),all.sort())
  // First what no eye can reach yet, the farthest first.
  assert.deepEqual(asked(77).sort(),without('mid d').sort())
  assert.deepEqual(asked(68).sort(),without('mid d','mid c').sort())
  // Then the layers in sight, the farthest through its sight first.
  assert.deepEqual(asked(67).sort(),without('mid d','mid c','fine b').sort())
  assert.deepEqual(asked(43).sort(),without('mid d','mid c','fine b').sort())
  assert.deepEqual(asked(42).sort(),without('mid d','mid c','fine b','mid b').sort())
  // With no room for the finest of the tile underfoot, the mid layers it
  // leaves room for are asked for.
  assert.deepEqual(asked(37).sort(),without('mid d','mid c','fine b','fine a').sort())
  assert.deepEqual(asked(17).sort(),without('mid d','mid c','fine b','fine a','mid b').sort())
  assert.deepEqual(asked(12).sort(),['base a','base b','base c','base d'])
  // Then tiles past the near ring, the farthest first.
  assert.deepEqual(asked(7).sort(),['base a','base b','base c'])
  assert.deepEqual(asked(5).sort(),['base a','base b'])
  // Never a tile in the near ring.
  assert.deepEqual(asked(1).sort(),['base a','base b'])
  assert.deepEqual(asked(0).sort(),['base a','base b'])
})

test('what the city holds whatever is decided counts against the budget',() => {
  const parts = [part('base','a',0,2),part('fine','a',0,25),part('mid','a',0,5)]
  assert.equal(spend(parts,40*MB,{band:0}).verdict.get('fine a'),'ask')
  const {verdict,spent,back} = spend(parts,40*MB,{band:0,fixed:10*MB})
  assert.equal(verdict.get('mid a'),'ask')
  assert.equal(verdict.get('fine a'),'wait')
  assert.equal(spent,17*MB)
  assert.deepEqual(back,{fine:{parts:1,bytes:25*MB,from:0}})
})

test('a part held back ends its own ring, and the other kind of layer goes on while it fits',() => {
  const parts = [part('base','a',0,2),part('mid','a',0,5),part('fine','a',0,60),part('mid','b',100,5),part('fine','b',100,3)]
  const {verdict,back,spent} = spend(parts,30*MB,{band:0})
  // No part of a kind is skipped for a smaller one of its kind behind it.
  assert.deepEqual(Object.fromEntries(verdict),{'base a':'ask','mid a':'ask','fine a':'wait','mid b':'ask','fine b':'wait'})
  assert.deepEqual(back,{fine:{parts:2,bytes:63*MB,from:0}})
  assert.equal(spent,12*MB)
})

test('nothing out of sight is asked for once a part in sight is held back, and no layer once a tile is',() => {
  const seen = [part('base','a',0,2),part('mid','a',0,5),part('fine','a',0,60),part('mid','c',250,1),part('fine','c',230,1,true)]
  assert.deepEqual(Object.fromEntries(spend(seen,30*MB,{band:0}).verdict),
    {'base a':'ask','mid a':'ask','fine a':'wait','mid c':'wait','fine c':'shed'})
  assert.equal(spend(seen,80*MB,{band:0}).verdict.get('mid c'),'ask')
  const tiles = [part('base','a',0,2),part('base','d',440,30),part('mid','a',0,1),part('fine','a',0,1,true)]
  assert.deepEqual(Object.fromEntries(spend(tiles,30*MB,{band:0}).verdict),
    {'base a':'ask','base d':'wait','mid a':'wait','fine a':'shed'})
})

test('a part at the edge is neither asked for nor let go',() => {
  assert.equal(BAND,.1)
  const at = (held,limit) => spend([part('base','a',0,10,true),part('mid','a',0,80,true),part('fine','a',0,10,held)],limit*MB).verdict.get('fine a')
  // 100 MB with it: asked for while that is a tenth under the budget.
  assert.equal(at(false,112),'ask')
  assert.equal(at(false,111),'wait')
  assert.equal(at(false,100),'wait')
  // Held, it stays until the budget is passed.
  assert.equal(at(true,111),'keep')
  assert.equal(at(true,100),'keep')
  assert.equal(at(true,99),'shed')
  // So a budget that wavers between the two changes nothing either way.
  for (const held of [false,true]) for (const limit of [100,104,108,111]) assert.equal(at(held,limit),held ? 'keep' : 'wait')
})

test('a tile in the near ring is asked for and kept whatever the budget',() => {
  const parts = [part('base','a',0,30),part('base','b',200,30,true),part('base','c',201,1,true),part('base','d',260,1)]
  const {verdict,spent,back} = spend(parts,10*MB)
  assert.deepEqual(Object.fromEntries(verdict),{'base a':'ask','base b':'keep','base c':'shed','base d':'wait'})
  assert.equal(spent,60*MB)
  assert.deepEqual(back.base,{parts:2,bytes:2*MB,from:201})
  const page = readFileSync(new URL('../src/island/index.js',import.meta.url),'utf8')
  assert.match(page,/must:kind === 'base' && d <= NEAR_RING/)
  // The nearer of the player and where they are heading.
  assert.match(page,/far = need\(e\[0\],e\[1\]\)/)
})

test('a part is thought to come to what its kind has come to so far, and is remembered once built',() => {
  const known = sizes({low:true})
  assert.equal(known.of('fine','0,0',2000),2000*PRIOR.low.fine)
  assert.equal(known.of('mid','0,0',2000),2000*PRIOR.low.mid)
  assert.equal(known.of('base','0,0',2000),2000*PRIOR.low.base)
  assert.equal(sizes().of('fine','0,0',1000),1000*PRIOR.high.fine)
  // Tiles that come out heavier than thought raise what the others are thought to be.
  known.learn('fine','0,0',2000,2000*8000)
  assert.equal(known.of('fine','0,0',2000),2000*8000)
  const after = known.of('fine','1,0',1000)
  assert(after > 1000*PRIOR.low.fine && after < 1000*8000)
  for (let k = 2; k < 40; k++) known.learn('fine',k+',0',2000,2000*8000)
  assert(Math.abs(known.ratio('fine')-8000) < 200)
  assert.equal(known.ratio('mid'),PRIOR.low.mid,'each kind its own')
  // Told twice, counted once; grown since, counted at what it is now.
  const once = known.ratio('fine')
  known.learn('fine','0,0',2000,2000*8000)
  assert.equal(known.ratio('fine'),once)
  known.learn('base','0,0',1000,3*MB)
  known.learn('base','0,0',1000,4*MB)
  assert.equal(known.of('base','0,0',1000),4*MB)
  assert.equal(known.ratio('base'),(4000*PRIOR.low.base+4*MB)/5000)
  // A tile with no such layers is remembered as none.
  known.learn('mid','9,9',500,0)
  assert.equal(known.of('mid','9,9',500),0)
  known.learn('mid','9,8',500,NaN)
  assert(known.of('mid','9,8',500) > 0)
})

// A city on a line of tiles, asked for and built in rounds as the page
// does: what is asked for comes at its true size, which the guess had wrong.
function settle(limit,truth,guess,rounds = 12) {
  const held = new Set(), known = new Map(), log = []
  for (let round = 0; round < rounds; round++) {
    const parts = truth.map(([kind,name,d,mb]) => part(kind,name,d,known.get(kind+' '+name) ?? guess(mb),held.has(kind+' '+name)))
    const {verdict} = spend(parts,limit*MB)
    let changed = 0
    for (const [key,v] of verdict) {
      if (v === 'ask') { held.add(key); changed++ }
      if (v === 'shed') { held.delete(key); changed++ }
    }
    for (const [kind,name,,mb] of truth) if (held.has(kind+' '+name)) known.set(kind+' '+name,mb)
    log.push(changed)
  }
  const bytes = truth.reduce((n,[kind,name,,mb]) => n+(held.has(kind+' '+name) ? mb : 0),0)
  return {held,log,bytes}
}

test('standing still, the city settles within its budget and stays there',() => {
  const truth = []
  for (let k = 0; k < 6; k++) {
    truth.push(['base',k,k*80,2+k%2])
    if (k*80 <= 300) truth.push(['mid',k,k*80,4+k])
    if (k*80 <= 200) truth.push(['fine',k,k*80,14+3*k])
  }
  for (const limit of [30,45,60,75,90,200]) for (const guess of [mb => mb,mb => mb*.6,mb => mb*1.5]) {
    const {held,log,bytes} = settle(limit,truth,guess)
    assert(log.slice(4).every(n => n === 0),'settled at '+limit+': '+log)
    // Tiles in the near ring are held whatever it costs.
    const floor = truth.filter(([kind,,d]) => kind === 'base' && d <= 200).reduce((n,p) => n+p[3],0)
    assert(bytes <= Math.max(limit,floor),limit+': '+bytes)
    for (const [kind,name,d] of truth) if (kind === 'base' && d <= 200) assert(held.has('base '+name))
    // What it holds of a kind is a ring: no nearer part missing inside it.
    for (const kind of ['mid','fine']) {
      const of = truth.filter(p => p[0] === kind), has = of.map(p => held.has(kind+' '+p[1]))
      assert(has.lastIndexOf(true) < (has.indexOf(false) < 0 ? Infinity : has.indexOf(false)),kind+' at '+limit+': '+has)
    }
  }
  // With the guess right it fills to a tenth under its budget at once.
  assert.deepEqual(settle(60,truth,mb => mb).log.slice(1),Array(11).fill(0))
})

test('the city\'s room is the card\'s part of the budget less what the card holds beside the city',() => {
  // 600 MB for the card, 520 on it, 200 of them the city's: 320 beside it.
  assert.equal(roomOf(600*MB,520*MB,200*MB),280*MB)
  // A sheet made 40 MB smaller is 40 MB more room; one that came, as much less.
  assert.equal(roomOf(600*MB,480*MB,200*MB),320*MB)
  assert.equal(roomOf(600*MB,560*MB,200*MB),240*MB)
  // The city's own bytes change nothing: its room is what it may come to.
  assert.equal(roomOf(600*MB,420*MB,100*MB),280*MB)
  // A scene that holds more than the card's part leaves none, never less.
  assert.equal(roomOf(300*MB,520*MB,200*MB),0)
  // While the scene is on its way to the card it counts as what is pledged
  // for it: a third of the card's part is the city's until then.
  assert.equal(roomOf(600*MB,40*MB,0,SCENE*600*MB),200*MB)
  assert.equal(roomOf(600*MB,40*MB,90*MB,SCENE*600*MB),200*MB,'tiles counted before they are sent')
  assert.equal(roomOf(600*MB,650*MB,150*MB,SCENE*600*MB),100*MB,'more than was pledged, once it is there')
  assert.equal(roomOf(300*MB,0,0,SCENE*300*MB),100*MB,'an iPhone loads with the room it has kept so far')
})

test('every device spends its room by worth, and only a capture that asks for nothing keeps all',() => {
  const page = readFileSync(new URL('../src/island/index.js',import.meta.url),'utf8')
  assert.match(page,/const room = ctx\.room > 0 \? \(\) => ctx\.room :\n\s*ctx\.card != null \? \(\) => roomOf\(ctx\.card,ctx\.held\?\.\(\)\.total \?\? 0,nearBytes\+extraBytes\+farBytes,loading \? SCENE\*ctx\.card : 0\) : null/)
  // Nothing else writes what was decided.
  assert.equal(page.match(/(?<!\.)\bspent = /g).length,2)
  assert.match(page,/let spent = null,/)
  assert.match(page,/if \(room\) spent = afford\(p\)/)
  assert.match(page,/return spend\(parts,room\(\),\{fixed:farBytes,band:loading \? 0 : BAND\}\)/)
  // Without a room each ask is by distance alone.
  assert.match(page,/need\(i,j\) <= reach && \(!spent \|\| say\(i\+','\+j\) === 'ask'\)\) request\(e\)/)
  assert.match(page,/else if \(want === 'ask' && \(!spent \|\| say === 'ask'\)\) requestExtra\(tile,name\)/)
  assert.match(page,/if \(!past && say\(tile\.key\) !== 'shed'\) continue/)
  // While the island loads the scene is counted as a share of the card's
  // part, and by the card alone once a frame has been drawn.
  assert.equal(SCENE,2/3)
  assert.match(page,/let loading = true\n/)
  assert.equal(page.match(/loading = /g).length,2)
  assert.match(page,/ctx\.tick\(\(t,dt,cam,p\) => \{\n\s*if \(!p\) return\n\s*\/\/[^\n]*\n\s*loading = false\n/)
  // The room is spent again once the city's bytes have changed, in play and
  // while the island loads: the far tier comes after the first tiles are
  // asked for.
  assert.match(page,/const respend = now => \{ if \(room && nearBytes\+extraBytes\+farBytes !== spentOn && now-spentAt > RESPEND\) plan\(player\) \}/)
  assert.match(page,/else respend\(began\)/)
  assert.equal(page.match(/respend\(performance\.now\(\)\)/g).length,2)
  // The first tiles are asked for round where play starts, so a room that
  // reaches few layers holds those the first frame shows.
  assert.match(page,/player\.fromArray\(start\?\.position \?\? \[0,0,0\]\)\n\s*plan\(player\)\n\s*shop\.forget\(\)/)
  const main = readFileSync(new URL('../src/main.js',import.meta.url),'utf8')
  assert.match(main,/ctx\.card=proof&&!means\.asked\?null:means\.card\n\s*ctx\.room=params\.has\('room'\)\?Number\(params\.get\('room'\)\)\*1048576:0/)
})

test('the account says what the budget is, what it is spent on and what it does not reach',() => {
  const means = budget({ask:460})
  const parts = [part('base','a',0,26,true),part('mid','a',0,20,true),part('fine','a',0,45,true),part('mid','c',250,39,true),part('fine','b',190,60)]
  const room = roomOf(means.card,372*MB,194*MB)
  assert.equal(room,(300-178)*MB)
  const {back} = spend(parts,225*MB,{fixed:64*MB})
  const a = account({budget:means,room:225*MB,held:{base:26*MB,mid:59*MB,fine:45*MB,far:64*MB},
    coming:{parts:1,bytes:5*MB},back,card:{buffers:300*MB,textures:72*MB,total:372*MB}})
  assert.deepEqual(a.budget,{bytes:460*MB,card:300*MB,builders:1,asked:true})
  assert.equal(a.room,225*MB)
  assert.deepEqual(a.spent,{base:26*MB,mid:59*MB,fine:45*MB,far:64*MB})
  assert.equal(a.city,194*MB)
  assert.deepEqual(a.coming,{parts:1,bytes:5*MB})
  assert.equal(a.free,26*MB)
  // The layers no eye can reach are what it does not reach, and the finest
  // that would pass it.
  assert.deepEqual(a.back,{mid:{parts:1,bytes:39*MB,from:250},fine:{parts:1,bytes:60*MB,from:190}})
  assert.equal(a.short,99*MB)
  assert.equal(a.reached,'mid','the coarsest kind held back')
  // What the card holds beside the city: its sheets and the whole island's parts.
  assert.equal(a.beside,178*MB)
})

test('how far the room reached is the coarsest kind of part it held back',() => {
  const one = {parts:1,bytes:MB,from:0}
  assert.equal(account({back:{}}).reached,'all')
  assert.equal(account({back:{fine:one}}).reached,'fine')
  assert.equal(account({back:{fine:one,mid:one}}).reached,'mid')
  assert.equal(account({back:{fine:one,base:one}}).reached,'base')
  assert.equal(account({back:{mid:{parts:0,bytes:0,from:Infinity}}}).reached,'all')
})

test('the account stands without a budget, a card or anything held',() => {
  const a = account()
  assert.equal(a.budget,null)
  assert.deepEqual(a.spent,{base:0,mid:0,fine:0,far:0})
  assert.equal(a.city,0)
  assert.equal(a.free,Infinity)
  assert.equal(a.short,0)
  assert.equal(a.beside,null)
  assert.equal(a.reached,'all')
})

test('the page shows the account, and counting it changes nothing the city holds',() => {
  const src = readFileSync(new URL('../src/island/index.js',import.meta.url),'utf8')
  assert.match(src,/get budget\(\) \{ return tally\(\) \}/)
  const tally = src.slice(src.indexOf('function tally()'),src.indexOf('// Over its room, the city lets spare parts go'))
  assert.match(tally,/account\(\{budget:ctx\.budget,room:room\?\.\(\),held,coming,back:spent\?\.back,card:ctx\.held\?\.\(\)\}\)/)
  assert.doesNotMatch(tally,/(nearBytes|extraBytes|farBytes|spent|spentOn|spentAt) [-+]?= /)
  assert.doesNotMatch(tally,/request|drop|evict|plan\(/)
})
