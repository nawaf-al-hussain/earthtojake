// The Print page of the pause menu (game/input/print.js): the settings'
// store (kept in this browser as the camera's are, sense.js), the page's
// markup, and the way the state lands on the render's gains — look.stock()
// (render/look.js) re-applies the switches over every quality level and
// every shed scale.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { EFFECTS, defaults, readOf, printSettings, row, page, printPanel } from '../src/game/input/print.js'
import { look } from '../src/render/look.js'

// A storage that answers like localStorage or stays silent, as a page
// without one does (sense.js).
const memory = () => {
  const map = new Map()
  return {getItem:k=>map.has(k)?map.get(k):null,setItem:(k,v)=>map.set(k,String(v)),removeItem:k=>map.delete(k)}
}
const silent = () => { throw new Error('no storage') }

test('the effects: twenty-four, named, each with its word and what it does',()=>{
  assert.equal(EFFECTS.length,24)
  assert.deepEqual(EFFECTS.map(e=>e.name),
    ['noir','bars','venom','neon','symbiote','hour','rain','ink','plates','ghost','stroke','echo','screen','hatch','rim','glass','rooms','glow','flourish','grain','vignette','air','group','layers'])
  for (const effect of EFFECTS) {
    assert.equal(effect.name,row(effect,true).match(/data-act="([^"]+)"/)[1],effect.name)
    assert(effect.label && effect.what,effect.name+' needs its word and its what')
  }
})

test('the defaults: every mark on but the two the level presets hold back and the seven modes',()=>{
  const state = defaults()
  assert.equal(Object.keys(state).length,24)
  const modes = new Set(['noir','bars','venom','neon','symbiote','hour','rain'])
  for (const effect of EFFECTS)
    assert.equal(state[effect.name],!(effect.name==='group'||effect.name==='layers'||modes.has(effect.name)))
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
  assert.deepEqual([0,1,2].map(n=>look.levels[n].noir),[0,0,0],'no preset holds noir — a mode, not a tier strength')
  assert.deepEqual([0,1,2].map(n=>look.levels[n].bars),[0,0,0],'no preset holds the bars either')
  assert.deepEqual([0,1,2].map(n=>look.levels[n].venom),[0,0,0],'no preset holds the venom charge')
  assert.deepEqual([0,1,2].map(n=>look.levels[n].neon),[0,0,0],'no preset holds 2099')
  assert.deepEqual([0,1,2].map(n=>look.levels[n].symbiote),[0,0,0],'no preset holds the symbiote')
  assert.deepEqual([0,1,2].map(n=>look.levels[n].hour),[0,0,0],'no preset holds the hour')
  assert.deepEqual([0,1,2].map(n=>look.levels[n].rain),[0,0,0],'no preset holds the rain')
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

test('look.stock(): a mode runs at full strength at every tier, and no preset turns it back',()=>{
  const {look} = stage()
  look.quality(2)
  look.stock({...defaults(),noir:true,bars:true,venom:true,neon:true,symbiote:true,hour:true,rain:true})
  assert.equal(look.gain.noir,1,'noir on at level 2')
  assert.equal(look.gain.bars,1,'the bars with it')
  assert.equal(look.gain.venom,1,'the venom charge on at level 2')
  assert.equal(look.gain.neon,1,'2099 with it')
  assert.equal(look.gain.symbiote,1,'the symbiote with it')
  assert.equal(look.gain.hour,1,'the hour on at level 2')
  assert.equal(look.gain.rain,1,'the rain with it')
  look.quality(0)   // the bare tier: a mode is not shed with the tiers
  assert.equal(look.gain.noir,1,'noir still on at level 0')
  assert.equal(look.gain.bars,1)
  assert.equal(look.gain.venom,1,'the suits are not shed with the tiers either')
  assert.equal(look.gain.neon,1)
  assert.equal(look.gain.symbiote,1)
  assert.equal(look.gain.hour,1,'the hour is not shed with the tiers either')
  assert.equal(look.gain.rain,1)
  look.quality(1)
  assert.equal(look.gain.noir,1)
  assert.equal(look.gain.venom,1)
  assert.equal(look.gain.hour,1)
  // Off, it is off at every tier; cleared, the presets stand alone.
  look.stock({...defaults(),noir:false,bars:false,venom:false,neon:false,symbiote:false,hour:false,rain:false})
  assert.equal(look.gain.noir,0)
  assert.equal(look.gain.bars,0)
  assert.equal(look.gain.venom,0)
  assert.equal(look.gain.neon,0)
  assert.equal(look.gain.symbiote,0)
  assert.equal(look.gain.hour,0)
  assert.equal(look.gain.rain,0)
  look.stock(null)
  assert.equal(look.gain.noir,0,'the presets hold neither')
  assert.equal(look.gain.venom,0,'the presets hold no suit either')
  assert.equal(look.gain.hour,0,'the presets hold no hour either')
  assert.equal(look.gain.rain,0,'the presets hold no shower either')
  // A Graphics cycle (quality() again) keeps a mode that is on.
  look.stock({...defaults(),noir:true,venom:true,hour:true,rain:true})
  look.quality(2)
  look.quality(0)
  assert.equal(look.gain.noir,1,'the cycle never turns the mode back')
  assert.equal(look.gain.venom,1,'nor a suit')
  assert.equal(look.gain.hour,1,'nor the hour')
  assert.equal(look.gain.rain,1,'nor the shower')
})

test('the tick lands noir on its own uniform and the suits on theirs: off nothing, on the mode',()=>{
  const {tickers,u,look} = stage()
  look.quality(2)
  look.stock({...defaults(),noir:false,bars:false,venom:false,neon:false,symbiote:false})
  tickers[0](0,.016)
  assert.deepEqual(u.noir.value.toArray(),[0,0,0,0],'noir off: the pass takes nothing')
  assert.deepEqual(u.suit.value.toArray(),[0,0,0,0],'the suits off: the pass takes nothing')
  look.stock({...defaults(),noir:true,bars:true,venom:true,neon:true,symbiote:true})
  tickers[0](.2,.016)
  // A node has no camera aspect, so the bar reads off the fallback screen;
  // and no matchMedia, so the clock runs as a page without the reduced-
  // motion request does — the lamp wobbles, never far.
  assert.equal(u.noir.value.x,1,'noir on')
  assert.ok(u.noir.value.y>.01&&u.noir.value.y<.5,'the bar is the 2.39:1 gate, sane on any screen')
  assert.ok(Math.abs(u.noir.value.w-1)<.03,'the lamp holds near its own light')
  assert.deepEqual(u.suit.value.toArray(),[1,1,1,0],'each suit its own channel, the fourth spare')
  // The seed steps at the shutter, twenty-four times a second, and holds
  // inside one; the flicker redraws at its own beat, sixteen a second, and
  // holds inside that. t=.2 sits in the fourth shutter, t=.21 crosses into
  // the fifth, t=.23 stays inside it, t=.5 crosses again.
  assert.equal(u.noir.value.z,1,'the seed stepped once, at the shutter the frame sits in')
  const lamp = u.noir.value.w
  tickers[0](.21,.016)
  assert.equal(u.noir.value.z,2,'the next shutter steps the seed once more')
  tickers[0](.23,.016)
  assert.equal(u.noir.value.z,2,'the same shutter, the same seed')
  assert.equal(u.noir.value.w,lamp,'the same beat, the same light')
  tickers[0](.5,.016)
  assert.equal(u.noir.value.z,3,'and the shutter after')
  // The suits are a still read: no clock of their own, the channels stand.
  assert.deepEqual(u.suit.value.toArray(),[1,1,1,0],'the suits keep their channels over the clock')
  // One suit alone lands on its own channel only.
  look.stock({...defaults(),venom:true})
  tickers[0](.6,.016)
  assert.deepEqual(u.suit.value.toArray(),[1,0,0,0],'venom alone')
  look.stock({...defaults(),neon:true})
  tickers[0](.7,.016)
  assert.deepEqual(u.suit.value.toArray(),[0,1,0,0],'2099 alone')
  look.stock({...defaults(),symbiote:true})
  tickers[0](.8,.016)
  assert.deepEqual(u.suit.value.toArray(),[0,0,1,0],'the symbiote alone')
  // The bars off leave the bar at zero; the amount stands.
  look.stock({...defaults(),noir:true,bars:false})
  tickers[0](.9,.016)
  assert.equal(u.noir.value.x,1)
  assert.equal(u.noir.value.y,0,'no gate without the bars switch')
  // Off again, and both uniforms go quiet at once.
  look.stock({...defaults()})
  tickers[0](1.1,.016)
  assert.deepEqual(u.noir.value.toArray(),[0,0,0,0])
  assert.deepEqual(u.suit.value.toArray(),[0,0,0,0])
})

test('the tick lands the weather on its uniform: off nothing, on the shower eases in, breathes and falls',()=>{
  const {tickers,u,look} = stage()
  look.quality(2)
  look.stock({...defaults(),rain:false})
  tickers[0](0,.016)
  assert.deepEqual(u.weather.value.toArray(),[0,0,0,0],'the shower off: the pass and the streets take nothing')
  look.stock({...defaults(),rain:true})
  tickers[0](.5,.016)
  const amount=u.weather.value.x,fall=u.weather.value.y
  assert.ok(amount>.002&&amount<.5,'the shower eases in — never a step, and the gust keeps it under its whole')
  assert.ok(fall>.005&&fall<.1,'the fall clock has walked one frame')
  assert.ok(u.weather.value.z>.6&&u.weather.value.z<1,'the gust breathes inside its band')
  assert.equal(u.weather.value.w,0,'the fourth channel spare')
  // The fall walks with the frames; the amount climbs toward its whole.
  for(let i=1;i<=20;i++)tickers[0](.5+i*.016,.016)
  assert.ok(u.weather.value.y>fall,'the fall clock walked on')
  assert.ok(u.weather.value.x>amount,'the amount climbed toward its whole')
  const peak=u.weather.value.x
  // Off again: the shower lifts, faster than it arrived, and settles to
  // its zeros — the streets and the picture as they were before it came.
  look.stock({...defaults(),rain:false})
  for(let i=0;i<40;i++)tickers[0](2+.016*i,.016)
  assert.ok(u.weather.value.x<peak,'the shower is lifting')
  for(let i=40;i<120;i++)tickers[0](2+.016*i,.016)
  assert.ok(u.weather.value.x<peak/4,'and mostly gone')
  for(let i=120;i<500;i++)tickers[0](2+.016*i,.016)
  assert.deepEqual(u.weather.value.toArray(),[0,0,0,0],'settled, the uniform holds its zeros')
})

test('the printed pass: the suits colour the picture, noir tones it under the filmic knee, the film over the toned frame',()=>{
  const frag = readFileSync(new URL('../src/render/finish.frag',import.meta.url),'utf8')
  assert.match(frag,/uniform vec4 noir;/,'the pass carries noir on its own uniform')
  assert.match(frag,/uniform vec4 suit;/,'the pass carries the suits on their own uniform')
  assert.match(frag,/uniform vec4 weather;/,'the pass carries the weather on its own uniform')
  assert.match(frag,/if\(noir\.x<=0\.\)return col;/,'the tone leaves the picture untouched while noir is off')
  assert.match(frag,/if\(noir\.x<=0\.\)return c;/,'the film leaves it untouched too')
  assert.match(frag,/if\(weather\.x<=\.001\|\|z>=2600\.\)return col;/,'the shower leaves the picture untouched while rain is off')
  for (const grade of ['venomGrade','neonGrade','symbioteGrade'])
    assert.match(frag,new RegExp('if\\(a<=0\\.\\)return col;'),grade+' leaves the picture untouched while its switch is off')
  const main = frag.slice(frag.indexOf('void main()'))
  const rained = main.indexOf('col=rainfall(col,p,z,veil)'), toned = main.indexOf('filmic(noirGrade('), filmed = main.indexOf('noirFilm(col,p')
  assert.ok(rained>=0,'the shower prints over the finished picture')
  assert.ok(toned>rained,'the grades and the tone are taken over what the shower drew')
  assert.ok(filmed>toned,'the film goes over the toned frame, last of all')
  assert.match(main,/col=filmic\(noirGrade\(suitGrade\(max\(col,vec3\(0\.\)\)\)\)\);/,'the suit colours the picture before noir\'s tone is taken over it')
  assert.match(main,/col=noirFilm\(col,p,gl_FragCoord\.xy\);/)
  // Each grade reads the finished picture by its own channel, in one
  // order: venom, then 2099, then the symbiote.
  const wrapper = frag.slice(frag.indexOf('vec3 suitGrade'),frag.indexOf('// The shower, drawn'))
  assert.match(wrapper,/venomGrade\(col,suit\.x\)/)
  assert.match(wrapper,/neonGrade\(col,suit\.y\)/)
  assert.match(wrapper,/symbioteGrade\(col,suit\.z\)/)
  // The grey voices the trails take while noir stands: read out of
  // gesture.frag, where the echoes are drawn.
  const trail = readFileSync(new URL('../src/render/gesture.frag',import.meta.url),'utf8')
  assert.match(trail,/mix\(vec3\(\.086,\.811,1\.083\),vec3\(1\.04,1\.02,\.99\),noir\.x\)/,'the blue trail takes its light grey')
  assert.match(trail,/mix\(vec3\(1\.16,\.12,\.226\),vec3\(\.05,\.05,\.05\),noir\.x\)/,'the red trail takes its dark grey')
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
