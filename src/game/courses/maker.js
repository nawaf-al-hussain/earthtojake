// The course maker: the player's own figure flies through the city, with no
// weight and passing through walls, seen from the usual view behind it, to
// hang a course's orbs in the order a run takes them, the start first.
//
// Flying goes where the view looks, up and down included (flight.js).
// Keys: WASD fly, Space rises and C or Ctrl sinks, Shift boosts; the mouse
// looks once captured (a click), the arrows look too and the wheel zooms.
// Touch: a stick on the lower left flies, a drag elsewhere looks and a
// pinch zooms, and Boost and Place sit under the right thumb. A pad: the
// left stick flies, the right looks, a trigger boosts, A places, X deletes
// the last, Y tries the course and B leaves.
// Each orb goes where the figure is, its middle the body's own: first the
// start, gold, where a run begins and its clock waits, then the rest.
// Delete last takes away the last orb, or with none the start; Start over
// clears it all. The layout is kept in this browser, one for each city.
import './maker.css'
import { Vector3 } from 'three'
import { layout, settle } from './layout.js'
import { marks, overlay } from './marks.js'
import { world } from './place.js'
import { flight } from './flight.js'
import { poise } from './poise.js'
import { createLens } from '../camera.js'
import { beat } from '../play.js'
import { MOST, FEET } from './code.js'

const glyph = path => '<svg aria-hidden="true" viewBox="0 0 24 24">'+path+'</svg>'
export const glyphs = {
  close:glyph('<path d="m5.5 3.6 6.6 6.5 6.4-6.4 2 2-6.4 6.4 6.5 6.6-2 2-6.5-6.6-6.6 6.6-2-2 6.6-6.6L3.6 5.6z"/>'),
  undo:glyph('<path d="M9 3.5 2.6 9.6 9 15.4v-4c5.8-.6 9.7 1.4 11.6 6.9C21 11 16.8 6.5 9 7.4z"/>'),
  play:glyph('<path d="M5 2.3 21.6 12 4.1 22.5z"/>'),
  share:glyph('<path d="M17.6 2.4a3.4 3.4 0 1 1-2.9 5.3L9.5 10.4a3.5 3.5 0 0 1 0 3.1l5.2 2.7a3.4 3.4 0 1 1-.9 1.9L8.6 15.4a3.4 3.4 0 1 1 0-6.8l5.2-2.6a3.4 3.4 0 0 1 3.8-3.6z"/>'),
  lock:glyph('<path d="M5.6 10.6 18.7 10l.5 11.4-13.5.6z"/><path class="line" d="M8.7 10.4C8.3 5 10 3.2 12.2 3.1s4 1.5 3.8 7"/>'),
  move:glyph('<path d="m12 1 4 4.4h-2.8v5.4h5.4V8L23 12l-4.4 4v-2.8h-5.4v5.4H16L12 23l-4-4.4h2.8v-5.4H5.4V16L1 12l4.4-4v2.8h5.4V5.4H8z"/>'),
  done:glyph('<path d="m2.6 12.6 2.3-2.2 4.6 4.5L19.4 4l2.2 2.3L9.6 19.8z"/>'),
  again:glyph('<path d="M12 2.6a9.4 9.4 0 1 1-8.9 12.5l2.9-1a6.3 6.3 0 1 0 1.8-6.9l2.6 2.6H2.6V2.6l3 3A9.4 9.4 0 0 1 12 2.6z"/>'),
  boost:glyph('<path d="M3 4.5 11.5 12 3 19.5zM12.5 4.5 21 12l-8.5 7.5z"/>'),
  place:glyph('<circle cx="12" cy="12" r="8.6" fill="none" stroke="currentColor" stroke-width="2.4"/><path d="M11 7h2v4h4v2h-4v4h-2v-4H7v-2h4z"/>')
}
const kbd = k => '<kbd>'+k+'</kbd>'

// Why the start or an orb cannot go where it would, in a few words.
const words = {
  full:'30 orbs: a full course', near:o=>'Too close to '+(o+1), start:'Too close to the start',
  edge:'Past the edge of the city', high:'Too high', low:'Too low: lift it clear', solid:'Inside a building'
}
const say = r => r ? (typeof words[r.why] === 'function' ? words[r.why](r.orb) : words[r.why] ?? 'Not here') : ''

const markup = `
  <div class="view" aria-hidden="true"></div>
  <header class="top">
    <button type="button" data-act="exit" class="exit" aria-label="Leave the maker">${glyphs.close}</button>
    <div class="name"><b>Course maker</b><span class="count"></span></div>
    <div class="tools">
      <button type="button" data-act="drop" class="drop" aria-keyshortcuts="Backspace">${glyphs.undo}<span>Delete last</span>${kbd('⌫')}</button>
      <button type="button" data-act="again" class="again" aria-label="Start over">${glyphs.again}<span>Start over</span></button>
      <button type="button" data-act="try" class="go">${glyphs.play}<span>Try it</span>${kbd('Enter')}</button>
      <button type="button" data-act="share" class="share">${glyphs.share}<span>Publish</span></button>
    </div>
  </header>
  <p class="say" aria-live="polite"></p>
  <p class="keys">${kbd('WASD')} Fly ${kbd('Shift')} Boost ${kbd('Space')} ${kbd('C')} Up, down
    <span>${kbd('Click')} or ${kbd('E')} Place ${kbd('⌫')} Delete last</span></p>
  <p class="prompt">Click to look with the mouse</p>
  <div class="pad">
    <div class="stick" aria-hidden="true"><i></i></div>
    <button type="button" data-hold="boost" class="boost" aria-label="Boost">${glyphs.boost}</button>
    <button type="button" data-act="place" class="place">${glyphs.place}<span>Place</span></button>
  </div>
  <div class="ask" role="alertdialog" aria-label="Start over" hidden>
    <p>Start over? The start and every orb go.</p>
    <div><button type="button" data-act="keep">Keep it</button><button type="button" data-act="clear" class="go">Start over</button></div>
  </div>
  <p class="note" role="status"></p>`

// The figure flies no lower than the street and no higher than this, and
// no farther past the city's edges than this.
const STREET = -19.2, HIGHEST = 720, OUTSIDE = 400

// The game pad's buttons, in the standard order.
const A = 1, B = 2, X = 4, Y = 8, LB = 16, RB = 32, LT = 64, RT = 128, UP = 1<<12, DOWN = 1<<13

// `host`: {ctx, game, city, saved, keep(bench), cleared(made) (whether
// Publish is open for it), test(made), share(made) (Publish), exit()}.
export function maker(host) {
  const {ctx,game} = host
  const camera = ctx.camera
  const root = document.createElement('div')
  root.className = 'ink-maker'
  root.innerHTML = markup
  root.hidden = true
  document.body.append(root)
  const get = s => root.querySelector(s)
  const view = get('.view'), note = get('.note'), sayNode = get('.say'), count = get('.count'), ask = get('.ask')
  const placeLabel = get('.place span'), stickNode = get('.stick'), knob = get('.stick i')
  const tools = {drop:get('.drop'),again:get('.again'),try:get('[data-act="try"]'),share:get('.share')}
  const lines = overlay(root)
  // Under everything else on the page: the controls stay over the marks.
  root.insertBefore(get('.lines'),get('.top'))
  root.insertBefore(get('.labels'),get('.top'))
  const drawn = marks(ctx)
  const here = world(ctx,game.motor)

  const bench = layout(host.saved ?? {},()=>{ dirty = true; checked = ''; host.keep?.(bench) })
  let open = false, dirty = true, asking = false, touch = matchMedia('(pointer: coarse)').matches
  let t = 0, noteTimer = 0, first = true, kept = null
  const keysDown = new Set(), held = {boost:new Set()}
  const look = {dx:0,dy:0,zoom:0}

  // The figure: where its feet are, which way it faces, and how it flies.
  const pos = new Vector3(), middle = new Vector3()
  let heading = 0
  const wings = flight(), carriage = poise()
  // The usual view behind the figure, a lens of the maker's own, which
  // takes the figure as standing (no fall to frame, no swing to follow),
  // and the pose the figure shows: in the air, moving as it flies.
  const rig = {position:pos,velocity:wings.velocity,yaw:0,cast:game.motor.cast,geo:game.motor.geo,
    action:{mode:'ground',age:1,velocity:wings.velocity,hand:0,anchor:null,wall:null,impact:0,tension:0,
      clearance:150,drop:0,catchSpeed:0,catchAge:1,releaseRise:0,dive:false}}
  let lens = null
  const pose = {}

  const abort = new AbortController()
  const on = (target,type,fn,options) => target.addEventListener(type,fn,{signal:abort.signal,...options})

  // ---- Where the next goes --------------------------------------------------
  // `next`: {kind:'start'|'orb'|'full', point (as drawn), at (as placed),
  // ok, why, soon}, at the middle of the figure's body. `soon`: only the one
  // just placed is too near, so the way on is to fly. The city is asked
  // again only when the place it would go, to the decimetre, or the course
  // has changed.
  let next = null, checked = ''
  function aim() {
    middle.copy(pos).y += FEET
    if (bench.full) {
      next = {kind:'full',ok:false,why:{why:'full'}}
      return
    }
    const at = settle(middle)
    // The start is the first orb, placed as any is.
    const kind = bench.start ? 'orb' : 'start'
    const key = kind+at.x+','+at.y+','+at.z
    if (key !== checked || next?.kind !== kind) {
      checked = key
      const why = bench.refuse(at) ?? (r => r && {why:r})(here.orb(at))
      const soon = why?.why === 'near' && why.orb === bench.count-1 || why?.why === 'start' && !bench.count
      next = {kind,at,ok:!why,why,soon,point:{x:0,y:0,z:0}}
    }
    // Drawn where it is, not to the decimetre, so it moves smoothly.
    next.point.x = middle.x
    next.point.y = middle.y
    next.point.z = middle.z
  }

  // ---- Acting ---------------------------------------------------------------
  function tell(text,ms=1800) {
    note.textContent = text
    note.classList.add('on')
    clearTimeout(noteTimer)
    noteTimer = setTimeout(()=>note.classList.remove('on'),ms)
  }
  function place() {
    if (asking || !next) return
    if (next.soon) return tell('Fly on first, then place orb '+(bench.count+1))
    if (!next.ok) return tell(say(next.why))
    if (next.kind === 'start') {
      bench.begin(next.at)
      tell('Start set: players begin here. Now fly to orb 1',2400)
    } else if (next.kind === 'orb') {
      const i = bench.add(next.at)
      if (i >= 0) tell('Orb '+(i+1)+' placed'+(bench.full ? '. The course is full' : ''),1200)
    }
  }
  function drop() {
    if (asking) return
    const gone = bench.drop()
    if (gone === 'orb') tell('Orb '+(bench.count+1)+' deleted',1000)
    else if (gone === 'start') tell('Start taken away',1000)
  }
  function again() {
    if (!bench.start) return
    asking = true
    ask.hidden = false
    if (locked()) document.exitPointerLock()
    ask.querySelector('.go').focus()
  }
  function answer(yes) {
    asking = false
    ask.hidden = true
    if (yes && bench.clear()) tell('Cleared. Set the start',1400)
  }
  const snapshot = () => ({city:host.city,start:{...bench.start},orbs:bench.orbs.map(o=>({...o}))})
  const acts = {
    exit:()=>host.exit(),
    drop, again, place,
    keep:()=>answer(false),
    clear:()=>answer(true),
    try:()=>{
      if (!bench.count) return tell(bench.start ? 'Place orb 1 first' : 'Set the start first')
      host.test(snapshot())
    },
    // Publish, once a test run of exactly this course has finished: locked,
    // a press says what it waits for, as its tip does.
    share:()=>{
      if (tools.share.dataset.tip) return tell(tools.share.dataset.tip)
      host.share(snapshot())
    }
  }

  // ---- Input ----------------------------------------------------------------
  const locked = () => document.pointerLockElement === view
  function lock() {
    if (locked() || !view.requestPointerLock) return
    try { view.requestPointerLock()?.catch?.(()=>{}) } catch {}
  }
  on(document,'pointerlockchange',()=>{
    root.classList.toggle('locked',locked())
    // Once found, the way to capture the mouse needs no more saying.
    if (locked()) root.classList.add('seen')
  })
  on(root,'click',e=>{
    const button = e.target.closest('button')
    if (!button) return
    if (button.dataset.act) acts[button.dataset.act]?.()
    button.blur()
  })

  const flying = new Set(['KeyW','KeyA','KeyS','KeyD','Space','KeyC','ShiftLeft','ShiftRight','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'])
  function keyboard(e) {
    if (!open) return
    const typing = e.target.matches?.('input,textarea,select') || e.target.isContentEditable
    if (typing || document.querySelector('dialog[open]')?.contains(e.target)) return
    e.stopPropagation()
    const {code} = e
    if (e.type === 'keyup') { keysDown.delete(code); return }
    // Undo, as everywhere, takes back the last placed.
    if ((e.ctrlKey || e.metaKey) && code === 'KeyZ') {
      e.preventDefault()
      if (!e.repeat) drop()
      return
    }
    // The browser's and the system's own shortcuts, and Tab, are theirs: as
    // in play, those can swallow a key's release, so all are let go. Ctrl
    // sinks, and flying on with it held is still flying.
    if (e.metaKey || e.altKey || code === 'Tab') { keysDown.clear(); return }
    if (e.ctrlKey && !code.startsWith('Control') && !flying.has(code)) return
    e.preventDefault()
    if (asking) {
      if (code === 'Escape') answer(false)
      else if (code === 'Enter' || code === 'NumpadEnter') answer(document.activeElement !== get('[data-act="keep"]'))
      return
    }
    keysDown.add(code)
    if (e.repeat) return
    if (code === 'KeyE') place()
    else if (code === 'Backspace' || code === 'Delete' || code === 'KeyZ') drop()
    else if (code === 'Enter' || code === 'NumpadEnter') bench.count ? acts.try() : place()
  }
  on(window,'keydown',keyboard,{capture:true})
  on(window,'keyup',keyboard,{capture:true})
  on(window,'blur',()=>{ keysDown.clear(); held.boost.clear() })

  // The mouse, as in play: a click captures it, and captured, it looks and
  // a click places. Uncaptured, a drag looks. The wheel zooms.
  let dragging = null
  on(view,'mousedown',e=>{
    if (!open || asking) return
    touch = false
    root.classList.remove('touch')
    if (locked()) {
      if (e.button === 0) place()
      return
    }
    if (e.button === 0) lock()
    dragging = {x:e.clientX,y:e.clientY}
  })
  on(window,'mousemove',e=>{
    if (!open) return
    if (locked()) {
      // A browser can report the jump to the middle as the capture begins.
      if (Math.abs(e.movementX) > 300 || Math.abs(e.movementY) > 300) return
      look.dx -= e.movementX*.0026
      look.dy += e.movementY*.00225
    } else if (dragging) {
      if (!e.buttons) { dragging = null; return }
      look.dx -= (e.clientX-dragging.x)*.0026
      look.dy += (e.clientY-dragging.y)*.00225
      dragging.x = e.clientX
      dragging.y = e.clientY
    }
  })
  on(window,'mouseup',()=>{ dragging = null })
  on(view,'wheel',e=>{
    e.preventDefault()
    const pixels = e.deltaY*(e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? innerHeight : 1)
    look.zoom += Math.max(-2,Math.min(2,pixels*(e.ctrlKey ? .038 : .0075)))
  },{passive:false})

  // Touch, as in play: a stick from the lower left, a drag anywhere else to
  // look, and two fingers to zoom.
  const fingers = new Map()
  let stick = null, pinch = null
  const STICK = 46, DEAD = 4
  function stickAt(x,y,dx = 0,dy = 0) {
    stickNode.style.transform = `translate(${x}px,${y}px)`
    knob.style.transform = `translate(${dx}px,${dy}px)`
  }
  on(view,'pointerdown',e=>{
    if (e.pointerType === 'mouse' || !open || asking) return
    touch = true
    root.classList.add('touch')
    e.preventDefault()
    view.setPointerCapture?.(e.pointerId)
    const f = {id:e.pointerId,x:e.clientX,y:e.clientY,ox:e.clientX,oy:e.clientY,out:{x:0,y:0}}
    if (!stick && f.x < innerWidth*.47 && f.y > innerHeight*.53) {
      f.role = 'stick'
      stick = f
      stickNode.classList.add('on')
      stickAt(f.x,f.y)
    } else {
      f.role = 'look'
      const other = [...fingers.values()].find(g=>g.role === 'look')
      if (other && !pinch) pinch = [other,f]
    }
    fingers.set(e.pointerId,f)
  })
  on(view,'pointermove',e=>{
    const f = fingers.get(e.pointerId)
    if (!f) return
    const oldX = f.x, oldY = f.y
    f.x = e.clientX
    f.y = e.clientY
    if (f.role === 'stick') {
      let a = f.x-f.ox, b = f.y-f.oy
      const d = Math.hypot(a,b)
      // A long drag pulls the stick's middle along.
      if (d > STICK+8) {
        f.ox = f.x-a*(STICK+8)/d
        f.oy = f.y-b*(STICK+8)/d
        a = f.x-f.ox
        b = f.y-f.oy
      }
      const unit = Math.min(1,Math.max(0,(Math.hypot(a,b)-DEAD)/(STICK-DEAD))), s = unit/Math.max(1,Math.hypot(a,b))
      f.out = {x:a*s,y:-b*s}
      stickAt(f.ox,f.oy,f.out.x*STICK,-f.out.y*STICK)
    } else if (pinch?.includes(f)) {
      const other = pinch[0] === f ? pinch[1] : pinch[0]
      look.zoom += (Math.hypot(other.x-oldX,other.y-oldY)-Math.hypot(other.x-f.x,other.y-f.y))*.018
    } else {
      look.dx -= (f.x-oldX)*.008
      look.dy += (f.y-oldY)*.0056
    }
  })
  function lift(e) {
    const f = fingers.get(e.pointerId)
    if (!f) return
    fingers.delete(e.pointerId)
    if (f === stick) {
      stick = null
      stickNode.classList.remove('on')
      knob.style.transform = ''
      stickNode.style.transform = ''
    }
    if (pinch?.includes(f)) pinch = null
  }
  on(view,'pointerup',lift)
  on(view,'pointercancel',lift)
  // Boost is held, from a thumb or a click.
  for (const button of root.querySelectorAll('[data-hold]')) {
    const role = button.dataset.hold
    on(button,'pointerdown',e=>{ e.preventDefault(); button.setPointerCapture?.(e.pointerId); held[role].add(e.pointerId); button.classList.add('down') })
    const up = e=>{ held[role].delete(e.pointerId); if (!held[role].size) button.classList.remove('down') }
    on(button,'pointerup',up)
    on(button,'pointercancel',up)
    on(button,'lostpointercapture',up)
  }
  on(root,'contextmenu',e=>e.preventDefault())

  // A pad, read each frame: its buttons act as they go down.
  let padBits = 0
  function pad() {
    const g = [...(navigator.getGamepads?.() ?? [])].find(p=>p?.connected && p.mapping === 'standard' && p.axes.length >= 4)
    if (!g) { padBits = 0; return null }
    let bits = 0
    for (let i = 0; i < 16; i++) {
      const b = g.buttons[i]
      if (b?.pressed || b?.value > .3) bits |= 1 << i
    }
    const down = bits & ~padBits
    padBits = bits
    return {g,bits,down}
  }
  const scale = (x,y,dead) => { const d = Math.hypot(x,y); return d < dead ? 0 : Math.min(1,(d-dead)/(1-dead))/d }

  // What the hands ask for this frame: {x, y, z, boost}, and the view's turn
  // into `look`.
  function hands(dt) {
    const k = c => keysDown.has(c)
    const out = {x:0,y:0,z:0,boost:k('ShiftLeft') || k('ShiftRight') || held.boost.size > 0}
    const steering = k('KeyW') || k('KeyS') || k('KeyA') || k('KeyD')
    if (steering) {
      out.x = k('KeyD')-k('KeyA')
      out.y = k('KeyW')-k('KeyS')
    } else if (stick) {
      out.x = stick.out.x
      out.y = stick.out.y
    }
    out.z = k('Space')-(k('KeyC') || k('ControlLeft') || k('ControlRight'))
    look.dx += (k('ArrowLeft')-k('ArrowRight'))*2.35*dt
    look.dy += (k('ArrowDown')-k('ArrowUp'))*1.38*dt
    const p = !asking && document.hasFocus() ? pad() : null
    if (p) {
      const [x,y,u,v] = p.g.axes
      const move = scale(x,y,.16), turn = scale(u,v,.14)
      if (!steering && !stick && move) {
        out.x = x*move
        out.y = -y*move
      }
      look.dx -= u*turn*2.8*dt
      look.dy += v*turn*1.6*dt
      look.zoom += (!!(p.bits & LB)-!!(p.bits & RB))*4*dt
      if (p.bits & (LT|RT)) out.boost = true
      if (!out.z) out.z = !!(p.bits & UP)-!!(p.bits & DOWN)
      if (p.down & A) place()
      if (p.down & X) drop()
      if (p.down & Y) acts.try()
      else if (p.down & B) acts.exit()
    }
    return out
  }

  // ---- The figure -------------------------------------------------------------
  function fly(dt,want) {
    const v = wings.step(dt,want,lens.yaw,lens.pitch)
    pos.addScaledVector(v,dt)
    // Never far past the city, nor under its streets.
    if (!here.within(pos.x,pos.z,-OUTSIDE)) {
      pos.addScaledVector(v,-dt)
      v.x = v.z = 0
    }
    if (pos.y < STREET || pos.y > HIGHEST) {
      pos.y = Math.max(STREET,Math.min(HIGHEST,pos.y))
      v.y = 0
    }
    // The figure faces the way the view looks and leans into its flight
    // (poise.js); its pose is play's own in the air, moving as it flies.
    if (first) carriage.reset(heading)
    const air = carriage.step(first ? 0 : dt,v,lens.yaw)
    heading = air.heading
    const actor = game.actor
    carriage.place(actor.root,pos)
    pose.velocity = air.felt
    actor.update(game.t+t,first ? 0 : dt,0,first,pose)
    first = false
  }

  // ---- The page -------------------------------------------------------------
  function paint() {
    dirty = false
    const n = bench.count
    count.textContent = bench.start ? n+' / '+MOST : 'Set the start'
    tools.drop.disabled = !bench.start
    tools.again.disabled = !bench.start
    tools.try.disabled = !n
    // Published only once a test run of this very course has finished.
    const shared = !!n && (host.cleared ? host.cleared(snapshot()) : true)
    const tip = !n ? 'Place an orb first' : shared ? '' : 'Finish a Try it run first'
    tools.share.classList.toggle('locked',!shared)
    tools.share.querySelector('svg').outerHTML = shared ? glyphs.share : glyphs.lock
    tools.share.dataset.tip = tip
    tools.share.setAttribute('aria-label',shared ? 'Publish' : 'Publish: '+tip)
    root.classList.toggle('started',!!bench.start)
  }
  let said = ''
  // The first steps say what to press; from the second orb its number does.
  function step() {
    const touch = root.classList.contains('touch')
    if (next.kind === 'start') return 'Fly where players should start, then '+(touch ? 'tap Set start' : 'press E')
    if (!bench.count) return 'Fly on, then '+(touch ? 'tap Place' : 'press E')+' for orb 1'
    return 'Place orb '+(bench.count+1)+(bench.count === 1 ? ', or Try it' : '')
  }
  function paintSay() {
    const text = !next ? '' : next.kind === 'full' ? say(next.why)
      : next.soon ? 'Fly on for orb '+(bench.count+1) : !next.ok ? say(next.why) : step()
    const wrong = !!next && !next.ok && !next.soon
    const state = text+next?.kind+(wrong ? '!' : '')
    if (state === said) return
    said = state
    sayNode.textContent = text
    sayNode.classList.toggle('wrong',wrong)
    placeLabel.textContent = next?.kind === 'start' ? 'Set start' : 'Place'
    get('.place').classList.toggle('wrong',wrong)
  }

  // Drawn no oftener than play is, once a step of the game's (play.js): a
  // faster screen shows a frame twice rather than asking for more. A canvas
  // of a new size is blank until drawn, so that is drawn at once.
  let pending = 0, since = 0, sized = ''
  function frame(elapsed) {
    if (!open) return
    elapsed = Math.max(0,elapsed || 0)
    since += elapsed
    pending += Math.min(elapsed,12*beat)
    const canvas = ctx.renderer?.domElement
    const size = canvas ? canvas.width+'x'+canvas.height : ''
    if (pending+.001 < beat && size === sized) return
    sized = size
    pending = Math.max(0,pending-beat*Math.floor((pending+.001)/beat))
    const dt = Math.min(.2,since)
    since = 0
    t += dt
    const want = hands(dt)
    lens.look({dx:look.dx,dy:look.dy,zoom:look.zoom,locked:locked()})
    look.dx = look.dy = look.zoom = 0
    fly(dt,want)
    lens.update(dt,want,pos)
    aim()
    if (dirty) paint()
    paintSay()
    const state = {orbs:bench.orbs,start:bench.start,next:next?.kind === 'full' ? null : next,body:pos}
    drawn.draw(state)
    ctx.render(game.t+t,dt,pos,game.actor)
    lines.draw(camera,state)
  }

  return {
    // Into the maker: the figure takes off from where it stands, or, back
    // from trying the course, from where it left off.
    open(resume) {
      open = true
      root.hidden = false
      document.body.classList.add('making')
      root.classList.toggle('touch',touch)
      keysDown.clear()
      look.dx = look.dy = look.zoom = 0
      // A button still down from the menu that opened the maker does nothing.
      padBits = pad()?.bits ?? 0
      const actor = game.actor
      let from = kept
      if (!resume || !from) {
        from = {pos:actor.root.position.clone(),heading:game.motor.yaw,view:{yaw:game.lens.yaw,pitch:game.lens.pitch}}
      }
      pos.copy(from.pos)
      heading = from.heading
      wings.reset()
      Object.assign(pose,game.motor.action,{mode:'air',velocity:wings.velocity,anchor:null,hand:0,wall:null,
        support:null,ascent:null,hoist:null,runWall:null,dive:false,touchdown:Infinity,clearance:150,drop:0,
        wetTouch:false,water:null,move:null,impact:0,tension:0})
      lens ??= createLens(camera,rig,ctx)
      lens.reset(from.view)
      first = true
      pending = beat
      since = 0
      // A line the figure was swinging on stays where it was, unseen, and
      // the city's own race steps out of the picture until play resumes.
      const rope = ctx.scene.getObjectByName('Silverpoint')
      if (rope) rope.visible = false
      game.race?.draw?.(camera,{hide:true})
      checked = ''
      dirty = true
      said = ''
      ctx.cut?.()
    },
    close() {
      kept = {pos:pos.clone(),heading,view:{yaw:lens.yaw,pitch:lens.pitch}}
      open = false
      answer(false)
      if (locked()) document.exitPointerLock()
      root.hidden = true
      document.body.classList.remove('making')
      drawn.hide()
      lines.clear()
      keysDown.clear()
      held.boost.clear()
      stick = pinch = null
      fingers.clear()
      // The figure goes back to where the game has it.
      const actor = game.actor
      actor.root.position.copy(game.motor.position)
      actor.root.rotation.set(0,game.motor.yaw,0,'XYZ')
      ctx.cut?.()
    },
    frame,
    tell,
    refresh() { dirty = true },
    get showing() { return open },
    get bench() { return bench },
    get made() { return bench.count ? snapshot() : null },
    get figure() { return pos.clone() },
    dispose() { abort.abort(); drawn.hide(); root.remove() }
  }
}
