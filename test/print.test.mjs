// The Print page of the pause menu (game/input/print.js): the settings'
// store (kept in this browser as the camera's are, sense.js), the page's
// markup, and the way the state lands on the render's gains — look.stock()
// (render/look.js) re-applies the switches over every quality level and
// every shed scale.
import test from 'node:test'
import assert from 'node:assert/strict'
import { EFFECTS, defaults, readOf, printSettings, row, page, printPanel } from '../src/game/input/print.js'
import { look } from '../src/render/look.js'

// A storage that answers like localStorage or stays silent, as a page
// without one does (sense.js).
const memory = () => {
  const map = new Map()
  return {getItem:k=>map.has(k)?map.get(k):null,setItem:(k,v)=>map.set(k,String(v)),removeItem:k=>map.delete(k)}
}
const silent = () => { throw new Error('no storage') }

test('the effects: seventeen, named, each with its word and what it does',()=>{
  assert.equal(EFFECTS.length,17)
  assert.deepEqual(EFFECTS.map(e=>e.name),
    ['ink','plates','ghost','stroke','echo','screen','hatch','rim','glass','rooms','glow','flourish','grain','vignette','air','group','layers'])
  for (const effect of EFFECTS) {
    assert.equal(effect.name,row(effect,true).match(/data-act="([^"]+)"/)[1],effect.name)
    assert(effect.label && effect.what,effect.name+' needs its word and its what')
  }
})

test('the defaults: every mark on but the two the level presets hold back',()=>{
  const state = defaults()
  assert.equal(Object.keys(state).length,17)
  for (const effect of EFFECTS) assert.equal(state[effect.name],!(effect.name==='group'||effect.name==='layers'))
})

test('a kept state reads back: partial merges over the defaults, junk is the defaults',()=>{
  assert.deepEqual(readOf(null),defaults())
  assert.deepEqual(readOf(''),defaults())
  assert.deepEqual(readOf('not json at all'),defaults())
  assert.deepEqual(readOf('[1,2,3]'),defaults())
  assert.deepEqual(readOf('{"ink":false}'),{...defaults(),ink:false})
  assert.deepEqual(readOf('{"ink":false,"no-such-effect":true}'),{...defaults(),ink:false},'unknown names dropped')
  assert.deepEqual(readOf('{"ink":0,"ghost":"yes"}'),{...defaults(),ink:false,ghost:true},'values become plain booleans')
  assert.deepEqual(readOf('{"ink":true,"plates":false,"group":true,"layers":true}'),
    {...defaults(),ink:true,plates:false,group:true,layers:true})
})

test('the store: changes kept at once, a silent storage keeps them for the page alone',()=>{
  const store = memory()
  const print = printSettings(() => store)
  assert.equal(print.on('ink'),true)
  print.set('ink',false)
  assert.equal(print.on('ink'),false)
  assert.deepEqual(JSON.parse(store.getItem('swing-print')),{...defaults(),ink:false},'the state lands in storage')
  assert.deepEqual(printSettings(() => store).state(),{...defaults(),ink:false},'a fresh store reads the kept state')
  // An unknown name changes nothing and keeps nothing.
  const before = store.getItem('swing-print')
  print.set('no-such-effect',true)
  assert.equal(store.getItem('swing-print'),before)
  // All and none.
  print.none()
  assert.deepEqual(print.state(),Object.fromEntries(EFFECTS.map(e=>[e.name,false])))
  print.all()
  assert.deepEqual(print.state(),Object.fromEntries(EFFECTS.map(e=>[e.name,true])))
  // Nothing readable kept is the defaults; a silent storage too.
  assert.deepEqual(printSettings(() => { throw new Error('no storage') }).state(),defaults())
})

test('the page: one row per effect, the whole print’s two moves, the way back',()=>{
  const state = {...defaults(),ink:false,air:false}
  const text = page(state)
  for (const effect of EFFECTS) {
    const on = state[effect.name]
    assert.match(text,new RegExp('data-act="'+effect.name+'" aria-pressed="'+on+'"'),effect.name)
    assert.match(text,new RegExp('id="print-'+effect.name+'-label"'),effect.name+' labels its switch')
    assert(text.includes('aria-labelledby="print-'+effect.name+'-label"'),effect.name+' switch names its label')
    assert.match(text,new RegExp('<span id="print-'+effect.name+'-label">'+effect.label),effect.name+' shows its word')
  }
  assert.match(text,/data-act="all">All on</)
  assert.match(text,/data-act="none">All off</)
  assert.match(text,/data-act="back">[\s\S]*Back/,'the page carries Back from the menu')
  assert(!page(state,true).match(/data-act="back"/),'straight from play an X stands in')
  assert.match(page(state,true),/data-act="close"/)
})

test('the panel: a switch flips, the store keeps it, the gains hear it at once',()=>{
  const store = memory()
  const print = printSettings(() => store)
  const stocks = []
  const node = {
    className:'', style:{}, dataset:{}, hidden:false, focus(){}, append(){}, querySelector:()=>null,
    addEventListener(kind,fn){ node.click = fn }, setAttribute(){}, innerHTML:'', contains:()=>false
  }
  globalThis.document = {createElement:()=>node}
  const panel = printPanel({print,look:{stock(state){stocks.push(state)}}})
  assert.equal(panel.label,'Print')
  const hit = act => ({dataset:{act},setAttribute(){},textContent:''})
  node.click({target:{closest:()=>hit('ink')}})
  assert.equal(print.on('ink'),false,'a tap flips the switch')
  assert.deepEqual(stocks.at(-1),{...defaults(),ink:false},'the gains hear the state at once')
  node.click({target:{closest:()=>hit('none')}})
  assert.deepEqual(print.state(),Object.fromEntries(EFFECTS.map(e=>[e.name,false])))
  node.click({target:{closest:()=>hit('all')}})
  assert.deepEqual(print.state(),Object.fromEntries(EFFECTS.map(e=>[e.name,true])))
  node.click({target:{closest:()=>null}})  // a click that is no button's: nothing.
  assert.deepEqual(stocks.length,3,'and no extra stock calls')
  delete globalThis.document
})

// The render's own side: the switches re-applied over every level change
// and shed scale, and the three carried gains reaching the printed pass.
function stage(){
  const tickers = []
  const u = {paint:{value:1},time:{value:0}}
  const ctx = {u,camera:{fov:50,position:{x:0,y:0,z:0}},tick:fn=>tickers.push(fn),
    action:null,actor:null,renderer:{getContext:()=>null}}
  const style = look(ctx)
  return {tickers,u,ctx,look:style}
}

test('look(): every gain the page names is on the gain table, at the presets’ own strength',()=>{
  const {look} = stage()
  for (const effect of EFFECTS)
    assert.equal(typeof look.gain[effect.name],'number',effect.name+' missing from the gain table')
  assert.deepEqual([0,1,2].map(n=>look.levels[n].grain),[0,1,1])
  assert.deepEqual([0,1,2].map(n=>look.levels[n].vignette),[0,1,1])
  assert.deepEqual([0,1,2].map(n=>look.levels[n].air),[0,1,1])
  assert.deepEqual([0,1,2].map(n=>look.levels[n].stroke),[1,1,1],'the strokes run at every tier, as they always have')
  assert.deepEqual([0,1,2].map(n=>look.levels[n].echo),[0,1,1],'the echoes are shed at the bare tier, as gesture.js sheds them')
})

test('look.stock(): a switch holds over every quality level and shed scale',()=>{
  const {look} = stage()
  look.quality(2)
  look.stock({...defaults(),ink:false,ghost:false,grain:true,stroke:false})
  assert.equal(look.gain.ink,0,'ink off at level 2')
  assert.equal(look.gain.ghost,0)
  assert.equal(look.gain.grain,1)
  assert.equal(look.gain.stroke,0,'the strokes off')
  assert.equal(look.gain.echo,1,'the trails stand at the preset')
  assert.equal(look.gain.plates,1,'an untouched switch keeps the preset')
  look.quality(0)   // the bare tier: its own preset, then the switches again
  assert.equal(look.gain.ink,0,'ink still off at level 0')
  assert.equal(look.gain.grain,0,'level 0 sheds the grain — the preset says so')
  assert.equal(look.gain.stroke,0,'the strokes still off at level 0')
  assert.equal(look.gain.echo,0,'level 0 sheds the trails — the preset says so')
  assert.equal(look.gain.ink,0)
  assert.equal(look.gain.plates,.7,'the bare tier’s own plate slip stands')
  look.stock(null)
  assert.equal(look.gain.ink,.6,'cleared, the presets stand alone')
})

test('the tick carries the three printed gains to the pass on extra.y/z/w and the motion family on trace',()=>{
  const {tickers,u,look} = stage()
  look.quality(2)
  look.stock({...defaults(),grain:false,vignette:false,air:false,stroke:false,echo:false})
  tickers[0](0,.016)
  assert.equal(u.extra.value.x,1,'flourishes on')
  assert.equal(u.extra.value.y,0,'grain off')
  assert.equal(u.extra.value.z,0,'vignette off')
  assert.equal(u.extra.value.w,0,'airborne ink off')
  assert.equal(u.trace.value.x,0,'the strokes off')
  assert.equal(u.trace.value.y,0,'the trails off')
  look.stock({...defaults()})
  tickers[0](.1,.016)
  assert.equal(u.extra.value.y,1,'grain on again')
  assert.equal(u.extra.value.z,1)
  assert.equal(u.extra.value.w,1)
  assert.equal(u.trace.value.x,1,'the strokes on again')
  assert.equal(u.trace.value.y,1,'the trails on again')
  assert.equal(u.press.value.x,1,'press keeps its own gains')
  assert.equal(u.press.value.y,1)
})
