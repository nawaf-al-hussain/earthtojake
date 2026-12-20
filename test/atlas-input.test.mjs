// Opening the big map from the corner map: a click or tap on it opens the
// map and captures nothing, a drag from it still turns the view, and while
// the game waits under the map no press reaches it. One key (MAP_KEY in
// controls.js) opens it too, a key nothing else takes.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { pointers } from '../src/game/input/pointers.js'
import { MAP_KEY, mapKey } from '../src/game/routes/plot.js'

// The game's pointers on stand-ins: the corner map a 100 px circle at
// (70, 70) of an 800 by 600 page.
function rig({paused=false,shown=true}={}) {
  const listeners = [], invoked = [], locks = [], classes = new Set()
  const on = (target,type,fn) => listeners.push({target,type,fn})
  const map = {getBoundingClientRect:()=>({left:20,top:20,right:120,bottom:120,width:100,height:100})}
  const page = {pointerLockElement:null,querySelector:s=>s.includes('.map') && shown ? map : null}
  const canvas = {dataset:{},closest:()=>null,setPointerCapture(){},hasPointerCapture:()=>false,releasePointerCapture(){},
    requestPointerLock(){ locks.push(true) },
    classList:{add:c=>classes.add(c),remove:c=>classes.delete(c),toggle:(c,on)=>on ? classes.add(c) : classes.delete(c),contains:c=>classes.has(c)}}
  const view = {}
  const ui = {pad:{querySelectorAll:()=>[]},activity(){},stick(){},press(){},aim(){}}
  const switches = () => ({set(){}})
  const held = {grip:switches(),jump:switches(),dive:switches()}
  const state = {paused}
  const saved = {document:globalThis.document,window:globalThis.window,innerWidth:globalThis.innerWidth,innerHeight:globalThis.innerHeight}
  Object.assign(globalThis,{document:page,window:view,innerWidth:800,innerHeight:600})
  const pointer = pointers(on,canvas,state,held,ui,action=>invoked.push(action))
  const fire = (target,type,event) => {
    for (const l of listeners) if (l.target === target && l.type === type)
      l.fn({type,target:canvas,isTrusted:false,preventDefault(){},buttons:1,...event})
  }
  const press = (type,id,points,more={}) => {
    const [first,...rest] = points
    fire(canvas,'pointerdown',{pointerId:id,pointerType:type,button:0,clientX:first[0],clientY:first[1],...more})
    for (const [x,y] of rest) fire(view,'pointermove',{pointerId:id,pointerType:type,clientX:x,clientY:y})
    const [x,y] = points.at(-1)
    fire(view,'pointerup',{pointerId:id,pointerType:type,clientX:x,clientY:y})
  }
  const restore = () => Object.assign(globalThis,saved)
  return {fire,press,invoked,locks,classes,pointer,state,canvas,restore}
}

test('a tap or a click on the corner map opens the big map, and captures nothing',()=>{
  const r = rig()
  try {
    r.press('touch',1,[[70,70],[74,73]])
    assert.deepEqual(r.invoked,['map'])
    r.press('mouse',2,[[90,40]])
    assert.deepEqual(r.invoked,['map','map'])
    assert.equal(r.locks.length,0,'A click on the map asked for the pointer')
    // A thumb finds a small map from just outside its rim.
    r.press('touch',3,[[70,123]])
    assert.equal(r.invoked.length,3)
    // Elsewhere a click captures the pointer, as it always has, and a tap opens nothing.
    r.press('mouse',4,[[500,300]])
    r.press('touch',5,[[700,100]])
    assert.equal(r.invoked.length,3)
    assert.equal(r.locks.length,1)
  } finally { r.restore() }
})

test('a drag that starts on the corner map turns the view and opens nothing',()=>{
  const r = rig()
  try {
    r.pointer.look(1/60)
    r.press('touch',1,[[70,70],[90,80],[130,110],[170,120]])
    assert.deepEqual(r.invoked,[])
    assert(r.pointer.look(1/60).dx < 0,'The drag did not turn the view')
    // A mouse dragged off it looks too, without asking for the pointer.
    r.fire(r.canvas,'pointerdown',{pointerId:2,pointerType:'mouse',button:0,clientX:70,clientY:70})
    r.fire(globalThis.window,'pointermove',{pointerId:2,pointerType:'mouse',clientX:140,clientY:90})
    assert(r.classes.has('looking'))
    assert(r.pointer.look(1/60).dx < 0)
    r.fire(globalThis.window,'pointerup',{pointerId:2,pointerType:'mouse',clientX:140,clientY:90})
    assert.deepEqual(r.invoked,[])
    assert.equal(r.locks.length,0)
  } finally { r.restore() }
})

test('the pointer over the corner map says it can be clicked',()=>{
  const r = rig()
  try {
    r.fire(r.canvas,'mousemove',{clientX:60,clientY:80})
    assert(r.classes.has('on-map'))
    r.fire(r.canvas,'mousemove',{clientX:400,clientY:300})
    assert(!r.classes.has('on-map'))
  } finally { r.restore() }
  // A map that is not shown is not there.
  const hidden = rig({shown:false})
  try {
    hidden.press('touch',1,[[70,70]])
    hidden.press('mouse',2,[[70,70]])
    assert.deepEqual(hidden.invoked,[])
    assert.equal(hidden.locks.length,1)
  } finally { hidden.restore() }
})

test('while the game waits under the map, no press reaches it',()=>{
  const r = rig({paused:true})
  try {
    for (const type of ['touch','mouse']) {
      r.press(type,1,[[70,70]])
      r.press(type,2,[[400,300],[500,350],[600,420]])
    }
    r.fire(r.canvas,'wheel',{deltaY:300,deltaMode:0})
    assert.deepEqual(r.invoked,[])
    assert.equal(r.locks.length,0)
    const {dx,dy,zoom,pointer} = r.pointer.look(1/60)
    assert.deepEqual({dx,dy,zoom},{dx:0,dy:0,zoom:0})
    if (pointer) assert.deepEqual(pointer,{dx:0,dy:0})
    assert.equal(r.pointer.x,0)
    assert.equal(r.pointer.y,0)
  } finally { r.restore() }
})

// The keyboard's tables, read from the source (the module brings its styles).
const source = readFileSync(new URL('../src/game/controls.js',import.meta.url),'utf8')
const table = name => source.match(new RegExp('const '+name+' = (?:new Set\\()?([\\[{][\\s\\S]*?\\n[\\]}])'))[1]

test('one key, kept in MAP_KEY, opens and closes the map, and nothing else takes it',()=>{
  const shortcuts = table('shortcuts'), actions = table('actions'), directions = table('directions')
  const key = MAP_KEY
  assert.match(source,/import \{ MAP_KEY \} from '\.\/routes\/plot\.js'/)
  assert.match(shortcuts,/\[MAP_KEY\]:'map'/)
  assert.equal(mapKey,key.replace('Key',''))
  assert.equal(shortcuts.match(/'map'/g).length,1)
  // M stays Music.
  assert.notEqual(key,'KeyM')
  assert.match(shortcuts,/KeyM:'toggleMusic'/)
  for (const other of [shortcuts,actions,directions]) assert.doesNotMatch(other,new RegExp('\\b'+key+'\\b'))
  // A shortcut works while paused, so the key closes the map it opened. Any other
  // key, the movement and the actions, stops at the pause.
  assert.match(source,/if \(!command && \(state\.paused \|\| !actions\[code\] && !directions\.has\(code\)\)\) return/)
})
