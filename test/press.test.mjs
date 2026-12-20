// One press of the swing button, one line. Held, the line stays on until
// it can no longer hold; then nothing new is cast until the button is let
// go and pressed again, unless the line was lost in a dive.
import test from 'node:test'
import assert from 'node:assert/strict'
import {createMotor} from '../src/game/motor.js'

const beat = 1/60
const ground = {tag:'building',x:0,y:-1,z:-200,w:600,h:2,d:800}
const block = (x,z,w,d,h) => ({tag:'building',grip:true,x,y:h/2,z,w,h,d})

// Play `seconds` of input, a function of time, and note every catch (a
// line where there was none, other than the next hold up a wall on a
// climb) and the moves made.
function fly(shapes,start,seconds,input,velocity=null,yaw=()=>0) {
  const motor = createMotor({shapes})
  motor.reset(start,0,0)
  if (velocity) motor.velocity.set(...velocity)
  const a = motor.action, lines = [], ticks = []
  let t = 0, had = false, climbing = false
  for (let i = 0; i < Math.round(seconds/beat); i++) {
    t += beat
    const press = input(t)
    motor.step(t,beat,press,yaw(t),0)
    if (a.anchor && !had && !climbing) lines.push({t,move:a.move,vy:motor.velocity.y})
    had = !!a.anchor
    climbing = !!a.ascent
    ticks.push({t,grip:!!press.grip,anchor:had,move:a.move,mode:a.mode,y:motor.position.y,vy:motor.velocity.y,ascent:!!a.ascent})
  }
  return {motor,lines,ticks}
}
const off = ticks => ticks.findIndex((k,i)=>i && ticks[i-1].anchor && !k.anchor)

// A street of towers, set off at a run from a low roof.
const avenue = [ground,block(0,30,16,16,40)]
for (let i = 0; i < 20; i++) for (const side of [-1,1])
  avenue.push(block(side*26,20-i*40,24,30,120+(i*7%3)*20))

test('a held line is the only line, however the view swings about',()=>{
  const {lines,ticks} = fly(avenue,[0,40,30],25,()=>({y:1,grip:true}),null,t=>Math.sin(t*1.3)*1.1)
  assert.equal(lines.length,1,'Lines caught while held: '+lines.map(l=>l.t.toFixed(2)).join(' '))
  // It did come off by itself, with the button still down, and stayed off.
  const end = off(ticks)
  assert(end > 0,'The held line never came off')
  assert(ticks.slice(end).every(k=>!k.anchor && k.grip))
})

test('let go and pressed again, each press catches a line of its own',()=>{
  const press = t => ({y:1,grip:(t%1.5) > .05})
  const {lines} = fly(avenue,[0,40,30],25,press,null,t=>Math.sin(t*1.3)*1.1)
  assert(lines.length >= 6,lines.length+' lines in 16 presses')
  // Every line follows a press, after at most the spring off a wall,
  // never the line before.
  for (const {t} of lines) assert((t%1.5) < .25 || t < .2,'A line caught '+(t%1.5).toFixed(3)+' s after its press')
  assert.equal(new Set(lines.map(l=>Math.floor(l.t/1.5))).size,lines.length,'One line per press')
})

test('landing with the button still down stands, and a fresh press springs and casts',()=>{
  // The held line swings back and forth along the block, goes over the
  // top and comes off, and the fall comes down on the street.
  const shapes = [ground,block(30,-60,36,300,60)]
  const {ticks,lines} = fly(shapes,[0,0,60],14,t=>({y:1,grip:!(t > 12 && t < 12.1)}))
  const landed = ticks.findIndex(k=>k.t > .5 && (k.mode === 'land' || k.mode === 'ground'))
  assert(landed > 0 && ticks[landed].t < 12,'Never came down')
  const held = ticks.slice(landed).filter(k=>k.t < 12)
  assert(held.every(k=>k.y < .1 && !k.anchor),'Jumped or cast again with the button held')
  assert.equal(lines.length,2)
  assert(lines[0].t < .3 && lines[1].t > 12.1 && lines[1].t < 12.4,'The second line came with the second press')
  assert(ticks.some(k=>k.t > 12.1 && k.t < 12.4 && k.vy > 10),'The fresh press springs off the ground')
})

// Down an avenue at speed on a held line, past the end of the block on the
// left, with a street opening behind it.
const corner = [ground,block(-30,40,36,140,200),block(30,-60,36,300,200)]
const atSpeed = [0,0,-40]

test('a hard turn of the view keeps the held line rather than trading it for a corner',()=>{
  const turn = t => t > .78 ? Math.min(1.5,(t-.78)*8) : 0
  const {lines,ticks} = fly(corner,[0,60,60],4,()=>({grip:true}),atSpeed,turn)
  assert.equal(lines.length,1)
  assert(ticks.every(k=>k.move !== 'corner'))
})

// The corner swing takes the place of the line in hand, and is the
// press's line: when it ends, nothing new is cast while the button is held.
function cornered({lines,ticks}) {
  assert.equal(lines.length,1)
  const start = ticks.findIndex(k=>k.move === 'corner')
  assert(start > 0,'Never went round the corner')
  const end = ticks.findLastIndex(k=>k.move === 'corner')
  assert(ticks.slice(end+1).every(k=>!k.anchor),'A line was cast after the corner with the button held')
  return ticks[start].t
}

test('a throw of the swing button still goes round the corner, and the corner is the press\'s line',()=>{
  const press = t => ({grip:true,whip:t > 1.58 && t < 1.88 ? -1 : 0})
  const at = cornered(fly(corner,[0,60,60],4,press,atSpeed))
  assert(at > 1.58 && at < 1.9)
})

test('steered hard with the keys on a held line, it still goes round the corner',()=>{
  const press = t => t > 1.5 && t < 1.8 ? {grip:true,locked:true,x:-1} : {grip:true,locked:true,y:1}
  const at = cornered(fly(corner,[0,60,60],4,press,atSpeed))
  assert(at > 1.5 && at < 1.8)
})

test('a held line met by a wall ahead still climbs it, and the climb is the press\'s line',()=>{
  // The wall stands where the swing meets it on the way up.
  const shapes = [ground,block(30,40,36,140,120),block(-30,40,36,140,120),block(0,-50,120,40,160)]
  const {ticks} = fly(shapes,[0,50,60],8,()=>({grip:true,y:1}),[0,0,-45])
  const climb = ticks.findIndex(k=>k.ascent)
  assert(climb > 0,'Never climbed')
  const end = ticks.findIndex((k,i)=>i > climb && !k.ascent && !k.anchor)
  assert(end > 0 && ticks.slice(end).every(k=>!k.anchor),'A line was cast after the climb with the button held')
})

// Falling hard past the avenue's towers with the button held from the
// start, the first line is caught in the dive. A block that stays in its
// path cuts it.
const post = (x,y,z,w=1,h=1,d=1) => ({tag:'building',x,y,z,w,h,d})
// The line is cut once it has been out of sight this long.
const hidden = Math.round(.2/beat)
const dive = (shapes,seconds=6) => fly(shapes,[0,200,0],seconds,()=>({grip:true,y:1}),[0,-60,-25])

test('a line lost while still diving leaves the held button one more catch',()=>{
  const {lines,ticks} = dive([...avenue,post(-7,145,-43,2,8,8)])
  assert(lines.length >= 2,'No second line after the first was cut in the dive')
  const end = off(ticks)
  assert(ticks[end-hidden].vy < -29,'The first line was not cut by a block met in the dive')
  assert(lines[1].t-ticks[end].t < .3,'The second line came late')
})

test('a line lost once the dive is over is not followed by another while held',()=>{
  const {lines,ticks} = dive([...avenue,post(-7.2,143.7,-43.8)])
  const end = off(ticks)
  assert(end > 0 && ticks[end].vy > -29,'The line was not cut after the dive')
  assert.equal(lines.length,1,'Lines caught while held: '+lines.map(l=>l.t.toFixed(2)).join(' '))
})

test('a dive with the button held hands it back: the line after the dive is caught',()=>{
  // Q while E stays down, then Q let go: the held E catches at once.
  const press = t => ({grip:true,y:1,dive:t > 2.4 && t < 3.4})
  const {lines,ticks} = fly(avenue,[0,40,30],5,press)
  const before = lines.filter(l=>l.t < 2.4).length
  assert.equal(before,1)
  const after = lines.find(l=>l.t > 3.4)
  assert(after && after.t < 3.6,'No line once the dive was let go')
  assert(ticks.filter(k=>k.t > 2.45 && k.t < 3.4).every(k=>!k.anchor))
})

test('presses let go before their lines end play out exactly as before',()=>{
  // The motor before one line per press caught on these ticks and came to
  // rest at this x, to the last bit of the path. The rule must not touch a
  // press that never outlives its line.
  const motor = createMotor({shapes:avenue})
  motor.reset([0,40,30],0,0)
  const catches = []
  let had = false
  for (let i = 1; i <= 900; i++) {
    motor.step(i*beat,beat,{y:1,grip:i%45 < 30},Math.sin(i*beat*1.3)*.4,0)
    if (motor.action.anchor && !had) catches.push(i)
    had = !!motor.action.anchor
  }
  assert.deepEqual(catches,[8,45,90,135,180,225,270,315])
  assert.equal(motor.position.x.toFixed(4),'-1.5284')
})
