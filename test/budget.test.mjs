import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {KINDS,asked,capped,halved,pixelsAcross,plates,sheetBudget,sized,trim,unseen} from '../src/render/budget.js'
import {release} from '../src/render/release.js'
import {swatches} from '../src/render/swatches.js'

// A phone held upright and a desktop window, in real pixels.
const PHONE = 1546, DESKTOP = 1920

test('by default every sheet is sent as it is painted today',() => {
  for (const low of [true,false]) for (const longest of [PHONE,DESKTOP,3840]) {
    const plan = sheetBudget({low,longest})
    assert(plan.idle,`${low ? 'light' : 'full'} at ${longest}`)
    for (const kind in KINDS) assert.equal(plan.shares[kind],1,kind)
  }
})

test('each sheet falls to one kind, and the crowd\'s name plates to none',() => {
  const plan = sheetBudget()
  const kinds = {
    'sundown':'sky','east':'sky','flight':'mural','Silk & ink u.scan':'figure','Silk & ink u.twill':'figure',
    'ShaderMaterial u.weave':'weave','El • steel, passengers and reflected light':'rail',
    'Repair seams and worn markings':'ground','Flagstones, corner plates and river ironwork':'ground',
    'Sidewalk • portraits and dress patterns':'ground','November • twig studies':'trees',
    'Plane trees • shedding bark':'trees','Island park plants u.card':'trees','Times Square screens u.atlas':'screens',
    'Island shopfronts u.card':'sheet','Shop windows and gold lettering':'sheet'
  }
  for (const [label,kind] of Object.entries(kinds)) assert.equal(plan.kindOf(label),kind,label)
  assert.equal(plan.kindOf('Crowd names'),null)
  assert.equal(plan.share('Crowd names'),1)
})

test('a share is unseen only from a whole doubling of texels over pixels',() => {
  assert.equal(unseen(2683,pixelsAcross(PHONE)),1)
  assert.equal(unseen(1000,1000),1)
  assert.equal(unseen(1999,1000),1)
  assert.equal(unseen(2000,1000),.5)
  assert.equal(unseen(4000,1000),.25)
  assert.equal(unseen(undefined,1000),1)
  assert.equal(unseen(2683,Infinity),1)
  // The sky's rows just above the horizon: all of them show on the phone,
  // and half of them are never sampled on a canvas of 761 pixels.
  assert.equal(sheetBudget({low:true,longest:761}).shares.sky,.5)
  assert.equal(sheetBudget({low:true,longest:762}).shares.sky,1)
  assert.equal(sheetBudget({low:true,longest:761}).shares.ground,1,'a sheet the camera reaches does not follow the canvas')
})

test('?textures= asks for full size, one share, or a share a kind',() => {
  assert.deepEqual(asked('full'),{all:1})
  assert.deepEqual(asked('0.5'),{all:.5})
  assert.deepEqual(asked('.25'),{all:.25})
  assert.deepEqual(asked('1'),{all:1})
  assert.deepEqual(asked('0.01'),{all:1/8},'no smaller than an eighth')
  assert.deepEqual(asked('ground:0.5,sky:.25'),{ground:.5,sky:.25})
  for (const none of [null,'','auto','2','-1','0','ground','ground:2','pavement:.5','ground:.5,','1e-1'])
    assert.equal(asked(none),null,String(none))
  const half = sheetBudget({low:true,longest:PHONE,ask:'0.5'})
  assert(!half.idle)
  for (const kind in KINDS) assert.equal(half.shares[kind],.5,kind)
  const some = sheetBudget({longest:DESKTOP,ask:'ground:0.5'})
  assert.equal(some.share('Repair seams and worn markings'),.5)
  assert.equal(some.share('sundown'),1)
  // Full size holds even where a line or the canvas would cut.
  assert.equal(sheetBudget({longest:400,ask:'full'}).shares.sky,1)
  assert(sheetBudget({longest:400,ask:'full'}).idle)
})

test('a sheet keeps at least a texel a side',() => {
  assert.deepEqual(sized(1983,793,.5),[992,397])
  assert.deepEqual(sized(2048,2048,1),[2048,2048])
  assert.deepEqual(sized(3,1,.125),[1,1])
})

test('byte plates halve to the mean of each four texels, plate by plate',() => {
  // Two plates of 4 by 2, one channel: no texel of one plate reaches the other.
  const data = Uint8Array.from([0,4,8,12, 4,8,12,16, 100,100,200,200, 100,100,200,201])
  assert.deepEqual([...halved(data,4,2,2,1)],[4,12,100,200])
  const rgba = new Uint8Array(2*2*4).fill(128)
  assert.deepEqual([...halved(rgba,2,2)],[128,128,128,128],'neutral stays neutral')
  const stack = {data:new Uint8Array(8*8*3*4).fill(7),width:8,height:8,depth:3}
  assert.equal(plates(stack,1).data,stack.data,'a whole share is the plate itself')
  const quarter = plates(stack,.25)
  assert.deepEqual([quarter.width,quarter.height,quarter.depth,quarter.data.length],[2,2,3,2*2*3*4])
  assert(quarter.data.every(v => v === 7))
})

test('the weave is painted at its share and keeps its plates',() => {
  const full = swatches(), half = swatches(.5)
  assert.deepEqual([full.image.width,full.image.height],[512,512])
  assert.deepEqual([half.image.width,half.image.height,half.image.depth],[256,256,full.image.depth])
  assert.equal(half.image.data.length,full.image.data.length/4)
  // The first texel of the first plate is the mean of the full plate's first four.
  const f = full.image.data, mean = c => (f[c]+f[4+c]+f[512*4+c]+f[512*4+4+c]+2) >> 2
  assert.deepEqual([...half.image.data.subarray(0,4)],[0,1,2,3].map(mean))
})

// A painted sheet on a mesh, as a material's own map or a shader's uniform.
function scene(...sheets) {
  const root = new T.Group()
  for (const {image,name = '',material = 'Paint',key = 'card',set} of sheets) {
    const map = new T.Texture(image)
    map.name = name
    map.needsUpdate = true
    set?.(map)
    const m = new T.ShaderMaterial({name:material,uniforms:{[key]:{value:map}}})
    root.add(new T.Mesh(new T.BufferGeometry(),m))
  }
  return root
}
const canvas = (width,height) => ({width,height})
const shrink = (image,width,height) => ({width,height,from:image})
const maps = root => root.children.map(mesh => Object.values(mesh.material.uniforms)[0].value)

test('with nothing to cut the sheets are not touched',() => {
  const image = canvas(1024,1024), root = scene({image,name:'Repair seams and worn markings'})
  const [map] = maps(root), version = map.version
  assert.deepEqual(trim({sheets:sheetBudget({low:true,longest:PHONE})},root,() => assert.fail('nothing is redrawn')),[])
  assert.deepEqual(trim({},root,() => assert.fail('nothing is redrawn')),[])
  assert.equal(map.image,image)
  assert.equal(map.version,version)
})

test('a sheet is cut to its kind\'s share once, and shared as its source was',() => {
  const road = canvas(1536,1536), shop = canvas(1024,640)
  const root = scene({image:road,name:'Repair seams and worn markings'},{image:road,name:'Repair seams and worn markings'},
    {image:shop,material:'Island shopfronts'})
  const ctx = {sheets:sheetBudget({low:true,longest:PHONE,ask:'ground:0.5'})}
  let drawn = 0
  const cut = trim(ctx,root,(...a) => (drawn++,shrink(...a)))
  assert.deepEqual(cut,[['Repair seams and worn markings',[1536,1536],[768,768]]])
  assert.equal(drawn,1)
  const [a,b,c] = maps(root)
  assert.equal(a.image,b.image,'both textures hold the one smaller sheet')
  assert.deepEqual([a.image.width,a.image.from],[768,road])
  assert.equal(c.image,shop,'another kind keeps its size')
  // A later pass, as each release makes, cuts nothing twice.
  assert.deepEqual(trim(ctx,root,() => assert.fail('cut twice')),[])
  assert.equal(a.image.width,768)
  assert.deepEqual(ctx.sheets.done,cut)
})

test('a source that one sheet alone held is let go as it is cut',() => {
  const painted = map => { map.isCanvasTexture = true }
  const alone = canvas(1024,1024), shared = canvas(1024,1024), hooked = canvas(1024,1024), plain = canvas(1024,1024)
  let closed = 0
  const bitmap = {width:1024,height:512,close:() => { closed++ }}, element = {width:1024,height:512,tagName:'IMG'}
  const root = scene({image:alone,name:'Signal hatch',set:painted},{image:bitmap,name:'Signal hatch'},
    {image:shared,name:'Signal hatch',set:painted},{image:shared,name:'Signal hatch',set:painted},
    {image:hooked,name:'Signal hatch',set:map => { painted(map); map.onUpdate = () => {} }},
    {image:plain,name:'Signal hatch'},{image:element,name:'Signal hatch'})
  const ctx = {sheets:sheetBudget({ask:'0.5'})}
  assert.equal(trim(ctx,root,shrink).length,6)
  const [a,b,c,d,e,f,g] = maps(root)
  for (const map of [a,c,d,e,f]) assert.deepEqual([map.image.width,map.image.height],[512,512])
  assert.deepEqual([alone.width,alone.height],[1,1],'A canvas the page painted is emptied')
  assert.equal(closed,1,'A bitmap is closed')
  assert.equal(c.image,d.image)
  assert.equal(shared.width,1024,'One that two sheets hold stays, as it does once sent')
  assert.equal(hooked.width,1024,'So does one whose sheet has a hook of its own')
  assert.equal(plain.width,1024,'and a canvas that is not the page\'s to empty')
  assert.deepEqual([g.image.width,element.width],[512,1024],'A decoded picture cannot be emptied')
  // A sheet that comes later with the emptied source is given its cut.
  const later = scene({image:alone,name:'Signal hatch',set:painted})
  assert.deepEqual(trim(ctx,later,() => assert.fail('cut twice')),[])
  assert.equal(maps(later)[0].image,a.image)
})

test('what must stay as painted is left alone',() => {
  const sheets = [
    {image:canvas(512,512),name:'Crowd names'},
    {image:canvas(512,512),name:'Signal hatch',set:map => { map.userData.dynamic = true }},
    {image:canvas(512,512),name:'Signal hatch',set:map => { map.magFilter = T.NearestFilter }},
    {image:{...canvas(512,512),isConnected:true},name:'Signal hatch'},
    {image:{data:new Uint8Array(4*4*4),width:4,height:4},name:'Shop light'},
    {image:canvas(1,1),name:'Signal hatch'}
  ]
  const root = scene(...sheets)
  // A sheet already on the card keeps the size it was sent at.
  const sent = scene({image:canvas(512,512),name:'Signal hatch'}), [held] = maps(sent)
  const renderer = {properties:{has:map => map === held,get:() => ({__webglTexture:{}})}}
  const ctx = {renderer,sheets:sheetBudget({ask:'0.5'})}
  assert.deepEqual(trim(ctx,root,shrink),[])
  assert.deepEqual(trim(ctx,sent,shrink),[])
  maps(root).forEach((map,k) => assert.equal(map.image,sheets[k].image,String(k)))
})

test('a sheet is cut before its source is registered, and the cut is let go once sent',t => {
  // The page's canvas, as far as the cut uses it.
  globalThis.document = {createElement:() => {
    const made = {width:0,height:0,getContext:() => ({drawImage:(...drawn) => Object.assign(made,{drawn})})}
    return made
  }}
  t.after(() => { delete globalThis.document })
  const image = {width:1024,height:512,tagName:'IMG'}, root = scene({image,material:'Silk & ink',key:'scan'})
  const ctx = {sheets:sheetBudget({ask:'figure:0.5'})}
  release(ctx,root)
  const [map] = maps(root), small = map.image
  assert.deepEqual([small.width,small.height],[512,256])
  assert.deepEqual(small.drawn,[image,0,0,512,256])
  assert.deepEqual(ctx.sheets.done,[['Silk & ink u.scan',[1024,512],[512,256]]])
  map.onUpdate()
  assert.equal(map.image,small)
  assert.deepEqual([small.width,small.height],[1,1],'emptied after its upload')
})

test('a scan decoded through an image element is brought within the light tier\'s size',() => {
  const plan = sheetBudget({low:true,longest:PHONE})
  const image = {width:2048,height:2048,tagName:'IMG'}, root = scene({image,material:'Silk & ink',key:'scan'})
  const [map] = maps(root), version = map.version
  assert.equal(capped(plan,map,1024,shrink),true)
  assert.deepEqual([map.image.width,map.image.height,map.image.from],[1024,1024,image])
  assert(map.version > version,'sent as the smaller picture')
  // The page's own canvas is registered to be let go once it is on the card.
  release({sheets:plan},root)
  assert.equal(typeof map.onUpdate,'function')
  // A bitmap was resized as it was decoded, and a small picture needs nothing.
  for (const kept of [{width:2048,height:2048},{width:1024,height:1024,tagName:'IMG'},{width:512,height:256,tagName:'IMG'}]) {
    const [other] = maps(scene({image:kept}))
    assert.equal(capped(plan,other,1024,() => assert.fail('redrawn')),false)
    assert.equal(other.image,kept)
  }
  assert.equal(capped(plan,undefined,1024,shrink),false)
})

test('an arm of the comparison sends every kind of sheet at no more than its share',() => {
  const plan = sheetBudget({low:true,longest:2556})
  assert.equal(plan.idle,true)
  plan.atMost(.5)
  assert.equal(plan.idle,false)
  for (const kind of Object.keys(KINDS)) assert.equal(plan.shares[kind],.5,kind)
  assert.equal(plan.share('El • paint'),.5)
  assert.equal(plan.share('Crowd names'),1,'the name plates keep their size')
  // A share already smaller stays, and none goes under the smallest a visit may ask for.
  const small = sheetBudget({low:true,longest:761})
  small.atMost(.75)
  assert.deepEqual([small.shares.sky,small.shares.sheet],[.5,.75])
  small.atMost(.01)
  assert.equal(small.shares.sheet,1/8)
  // Nothing to do at 1 or with nothing said, and ?textures keeps what it asked for.
  for (const none of [1,2,0,null,undefined,NaN]) { const p = sheetBudget({low:true}); p.atMost(none); assert.equal(p.idle,true,String(none)) }
  const whole = sheetBudget({low:true,ask:'full'})
  whole.atMost(.5)
  assert.equal(whole.shares.sheet,1)
  const some = sheetBudget({low:true,ask:'ground:0.25'})
  some.atMost(.5)
  assert.deepEqual([some.shares.ground,some.shares.sheet],[.25,1])
})
