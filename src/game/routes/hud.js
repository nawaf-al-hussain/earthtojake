import { minimap } from './minimap.js'
import { cityName } from '../../map.js'
import { Vector3 } from 'three'

const style = `
.ink-route {
  --left:env(safe-area-inset-left,0px);
  --right:env(safe-area-inset-right,0px);
  --top:env(safe-area-inset-top,0px);
  --paper:#ffedcf;
  --light:#ffbd75;
  --ink:#201b34;
  position:fixed;
  inset:0;
  z-index:1;
  color:var(--paper);
  font:500 14px/1.2 Barlow,sans-serif;
  pointer-events:none;
  user-select:none;
  -webkit-user-select:none;
}
.ink-route[hidden], .ink-route [hidden] {display:none!important}
.ink-route .watch {
  position:absolute;
  top:calc(var(--top) + clamp(12px, 2.4vh, 28px));
  left:calc(var(--left) + clamp(12px, 2vw, 36px));
  white-space:nowrap;
  transform-origin:top left;
}
.ink-route {--map:clamp(84px,11vw,124px)}
.ink-route .map {
  position:absolute;
  top:calc(var(--top) + clamp(12px, 2.4vh, 28px));
  left:calc(var(--left) + clamp(12px, 2vw, 36px));
  width:var(--map);
  height:var(--map);
  border-radius:50%;
  filter:drop-shadow(0 3px 0 #161328a0);
}
.ink-route.mapped :is(.watch,.mode) {left:calc(var(--left) + clamp(12px, 2vw, 36px) + var(--map) + 10px)}
/* Out of a run, where the clock is in one: which way the game is played
   now, free roam or the clock waiting at the start, and how to start. */
.ink-route .mode {
  position:absolute;
  top:calc(var(--top) + clamp(12px, 2.4vh, 28px));
  left:calc(var(--left) + clamp(12px, 2vw, 36px));
  display:flex;
  flex-direction:column;
  align-items:flex-start;
  gap:3px;
  white-space:nowrap;
}
.ink-route .mode b {
  padding:5px 12px 6px 11px;
  font:italic 800 17px/1 'Barlow Condensed',sans-serif;
  letter-spacing:.03em;
  text-transform:uppercase;
  color:var(--paper);
  background:#161328c8;
  clip-path:polygon(2% 3%,91% 0,84% 2%,100% 1%,97% 87%,98% 83%,97% 95%,52% 100%,0 95%,1% 52%,0 60%);
}
.ink-route .mode .how {
  display:flex;
  align-items:center;
  gap:5px;
  margin:0 4px;
  font:500 13px/1 Barlow,sans-serif;
  color:var(--paper);
  text-shadow:0 1px 2px #161328;
}
.ink-route .mode kbd {
  font:italic 800 13px/1 'Barlow Condensed',sans-serif;
  text-transform:uppercase;
  padding:2px 5px;
  min-width:11px;
  text-align:center;
  color:var(--ink);
  background:var(--paper);
  border-radius:3px;
  text-shadow:none;
}
/* The key to start for the hand played with: R on a keyboard, View on a
   gamepad, and on a touch screen none, as Restart is on the pause menu. */
.ink-route .mode .pad, .ink-route .mode.ready .start, .ink-route .mode:not(.ready) .wait {display:none}
body:has(.ink-controls.controller) .ink-route .mode .pad {display:inline-block}
body:has(.ink-controls.controller) .ink-route .mode .keys,
body:has(.ink-controls.touch) .ink-route .mode .how,
body:has(>#open-full) .ink-route .mode .how {display:none}
/* Out of a frame the clock is at the right, under the top row (live.js),
   its notes under it and the split to its left. */
body:not(:has(>#open-full)) .ink-route :is(.watch,.watch.watch,.mode,.mode.mode) {
  top:calc(var(--top) + 60px);
  left:auto;
  right:calc(var(--right) + 14px);
  display:flex;
  flex-direction:column;
  align-items:flex-end;
  transform-origin:top right;
}
body:not(:has(>#open-full)) .ink-route .split {left:auto;right:158px}
body:not(:has(>#open-full)) .ink-route .note {margin:-3px 5px 0 0}
/* A phone on its side has the action buttons down its right edge: the clock
   is under the row there too, as on every screen, and stops short of Jump. */
@media(max-height:480px) and (min-aspect-ratio:3/2){
  body:has(.ink-controls.touch):not(:has(>#open-full)) .ink-route :is(.watch,.watch.watch,.mode,.mode.mode) {right:calc(var(--right) + clamp(18px,5vw,60px) + 76px)}
}
/* A narrow screen wraps the course list under the row: the clock goes
   under it. */
@media (max-width:599px) and (min-height:481px),(max-width:599px) and (max-aspect-ratio:1499/1000) {
  body:not(:has(>#open-full)) .ink-route :is(.watch,.watch.watch,.mode,.mode.mode) {top:calc(var(--top) + 100px)}
}
.ink-route .face {
  width:164px;
  box-sizing:border-box;
  padding:8px 15px 9px 14px;
  display:grid;
  grid-template-columns:92px 37px;
  align-items:center;
  gap:1px 6px;
  background:#161328e8;
  clip-path:polygon(2% 3%,91% 0,84% 2%,100% 1%,97% 87%,98% 83%,97% 95%,52% 100%,0 95%,1% 52%,0 60%);
}
.ink-route .leg, .ink-route time {
  font:italic 800 17px/1 'Barlow Condensed',sans-serif;
  text-transform:uppercase;
}
.ink-route .leg {color:var(--light);letter-spacing:.015em;min-width:0;overflow:hidden;white-space:nowrap}
.ink-route time {
  font-size:28px;
  font-variant-numeric:tabular-nums;
  letter-spacing:.015em;
}
.ink-route time.long {font-size:22px}
.ink-route .total {justify-self:center}
.ink-route .quill {width:33px;height:22px;justify-self:center}
.ink-route .note {
  display:table;
  margin:-3px 0 0 5px;
  padding:4px 11px 6px;
  font-size:14px;
  color:var(--ink);
  background:var(--paper);
  clip-path:polygon(1% 8%,100% 0,99% 57%,100% 45%,99% 93%,12% 100%,15% 97%,0 100%);
}
.ink-route .note:empty {display:none}
.ink-route .split {
  position:absolute;
  left:158px;
  top:9px;
  padding:5px 10px 6px 9px;
  font:italic 800 21px/1 'Barlow Condensed',sans-serif;
  font-variant-numeric:tabular-nums;
  color:var(--ink);
  background:var(--paper);
  clip-path:polygon(0 9%,100% 0,97% 88%,3% 100%);
  transform:rotate(-2deg);
}
.ink-route .split.ahead {background:#5fe3cb}
.ink-route .split.behind {background:#ff8f7c}
.ink-route .hint {
  position:absolute;
  top:calc(var(--top) + 20vh);
  left:50%;
  display:flex;
  flex-direction:column;
  align-items:center;
  width:max-content;
  max-width:calc(100% - 24px);
  white-space:nowrap;
  font:italic 800 21px/1 'Barlow Condensed',sans-serif;
  letter-spacing:.02em;
  text-transform:uppercase;
  transform:translateX(-50%) rotate(-1deg);
  animation:ink-hint .5s ease both;
}
/* The title card: the city's name or a player course's, large, and the line
   under it. A long name is smaller, and on a narrow screen takes two lines. */
.ink-route .hint .city {
  padding:10px 28px 12px;
  font-size:clamp(40px,7.5vmin,66px);
  color:var(--paper);
  background:#161328e8;
  clip-path:polygon(2% 3%,91% 0,84% 2%,100% 1%,97% 87%,98% 83%,97% 95%,52% 100%,0 95%,1% 52%,0 60%);
}
.ink-route .hint .city.long {
  font-size:clamp(30px,6vmin,52px);
  white-space:normal;
  overflow-wrap:anywhere;
  text-align:center;
  text-wrap:balance;
}
.ink-route .hint .line {
  margin-top:-3px;
  padding:7px 18px 9px;
  color:var(--ink);
  background:var(--light);
  clip-path:polygon(1% 8%,100% 0,99% 57%,100% 45%,99% 93%,12% 100%,15% 97%,0 100%);
}
/* Gone, it fades for a moment. */
.ink-route .hint.fading[hidden] {display:flex!important;animation:ink-hint-out .6s ease both}
@keyframes ink-hint {from {opacity:0;transform:translateX(-50%) translateY(8px) rotate(-1deg)}}
@keyframes ink-hint-out {to {opacity:0}}
/* The city list open (live.js): the card steps aside until it closes. */
.ink-route .hint > * {transition:opacity .25s}
body:has(.ink-city.open) .ink-route .hint > * {opacity:0}
/* Paused, the map and the clock stay, and these give way to the card. */
body:has(.ink-controls dialog[open]) .ink-route :is(.hint,.tip,.mode) {visibility:hidden}
@media(prefers-reduced-motion:reduce){
  .ink-route .hint {animation:none}
  .ink-route .hint.fading[hidden] {display:none!important}
  .ink-route .hint > * {transition:none}
}
/* A large screen: a quarter larger, growing up from its foot. */
@media(min-width:1280px) and (min-height:640px){
  .ink-route .hint {scale:1.25;transform-origin:0 100%}
}
.ink-route .tip {
  --l:29px;--r:29px;--b:42px;--t:22px;
  position:absolute;
  width:96px;
  margin:-26px 0 0 -48px;
  left:clamp(calc(var(--left) + var(--l)),var(--x),calc(100% - env(safe-area-inset-right,0px) - var(--r)));
  top:calc(clamp(calc(var(--top) + var(--t)),var(--y),calc(100% - env(safe-area-inset-bottom,0px) - var(--b))) + var(--dy,0px));
  text-align:center;
  filter:drop-shadow(0 1px 1px #160e23aa);
}
.ink-route .tip.thumbs {
  --edge:clamp(18px,5vw,60px);
  --base:clamp(20px,6vh,64px);
  --l:calc(var(--edge) + 138px);
  --r:calc(var(--edge) + 122px);
  --b:calc(var(--base) + 172px);
  --t:87px;
}
.ink-route .tip.by-watch {--t:142px}
body:not(:has(>#open-full)) .ink-route .tip.by-clock {--t:192px}
@media (max-width:599px) and (min-height:481px),(max-width:599px) and (max-aspect-ratio:1499/1000) {
  body:not(:has(>#open-full)) .ink-route .tip.by-clock {--t:232px}
}
@media(max-height:480px) and (min-aspect-ratio:3/2){
  body:has(.ink-controls.touch):not(:has(>#open-full)) .ink-route .tip.by-clock {--t:122px}
}
@media(max-aspect-ratio:1/1),(max-width:500px) {
  .ink-route .tip.thumbs {--l:29px;--r:29px;--b:calc(var(--base) + 276px)}
}
.ink-route .tip svg {display:block;width:62px;height:54px;margin:auto;overflow:visible}
.ink-route .tip .pulse {animation:ink-pulse 1.1s ease-in-out infinite}
@keyframes ink-pulse {50% {scale:1.12}}
@media(prefers-reduced-motion:reduce){.ink-route .tip .pulse {animation:none}}
.ink-route .tip.past svg {filter:drop-shadow(0 1px 2px #130c24)}
.ink-route .tip .chevron {display:none;width:44px;height:30px;margin:2px auto 0}
.ink-route .tip.mark {translate:0 -100%;margin-top:-6px}
.ink-route .tip.mark .chevron {display:block}
.ink-route .tip.mark .quill {display:none!important}
.ink-route .tip.ready {translate:0 0;margin-top:calc(8vmin - 14px)}
.ink-route .tip.ready svg {display:none!important}
.ink-route .range {
  display:inline-block;
  color:var(--paper);
  font:italic 800 25px/1 'Barlow Condensed',sans-serif;
  padding:4px 10px 5px;
  border:2px solid #47d8c7;
  white-space:nowrap;
  background:#161328df;
  clip-path:polygon(0 8%,100% 0,96% 91%,3% 100%);
}
@media(max-height:480px),(max-width:450px){
  .ink-route .watch {transform:scale(.9)}
  .ink-route .hint {font-size:18px}
}
/* A phone held upright: the card goes below the top row (live.js), the
   course list and the clock under it. */
@media(max-aspect-ratio:3/4){
  .ink-route .hint {top:calc(var(--top) + max(20vh,168px))}
}
/* A short screen (a phone on its side): up in the top row, between the map
   and the corner, to stay above the player's head. */
@media(max-height:480px) and (min-aspect-ratio:3/2){
  .ink-route .hint {top:calc(var(--top) + 14px)}
}
/* The X card's frame: the map holds the row's left end and the pause button
   and the link to the full game its right, so the card is smaller, to fit
   between them. */
@media (max-width:419px) and (max-height:300px) {
  body:has(>#open-full) .ink-route .hint {scale:.72;transform-origin:0 0}
  /* No room on its top row beside the count of players: the clock alone. */
  body:has(>#open-full) .ink-route .mode {display:none}
}
@media(max-width:720px) {
  body:has(.ink-route:not([hidden])) .ink-controls.touch :is(.cue,output) {
    top:calc(160px + var(--top));
    left:50%;
  }
}
/* Narrower, the course list is under the row, and in a race the clock. */
@media (max-width:599px) and (min-height:481px),(max-width:599px) and (max-aspect-ratio:1499/1000) {
  body:not(:has(>#open-full)) .ink-controls.touch :is(.cue,output) {top:calc(104px + var(--top))}
  body:not(:has(>#open-full)):has(.ink-route:not([hidden])) .ink-controls.touch :is(.cue,output) {top:calc(200px + var(--top))}
}
`

const markup = `<style>${style}</style>
  <div class="watch">
    <div class="face">
      <span class="leg"></span>
      <span class="total" aria-live="polite"></span>
      <time role="timer"></time>
      <svg class="quill" viewBox="0 0 38 24" aria-hidden="true">
        <path fill="#39d7be" d="M4 9Q13 10 16 17Q9 16 7 13L13 14Q6 12 4 9M22 17Q25 11 34 9L27 14L32 13Q26 17 22 17M12 18L16 19L12 20Z M21 19L27 18L25 20Z"/>
        <path fill="#ffbd75" d="M1 2C6 6 17 3 17 17Q14 11 10 10L14 10Q6 9 1 2M21 17C20 4 29 9 37 2L31 9L24 12L30 10Z"/>
        <path fill="#fff1d6" d="M2 3Q16 5 16 12Q13 8 2 3M22 12Q24 7 35 4Z"/>
      </svg>
    </div>
    <span class="split" hidden></span>
    <span class="note" role="status"></span>
  </div>
  <div class="mode" role="status" hidden>
    <b>Free roam</b>
    <span class="how start"><kbd class="keys">R</kbd><kbd class="pad">View</kbd>Start course</span>
    <span class="how wait">Clock starts as you leave</span>
  </div>
  <div class="hint" role="status" hidden><span class="city"></span><span class="line">Hit every checkpoint</span></div>
  <div class="tip" aria-hidden="true">
    <svg class="arrow pulse" viewBox="0 0 32 28">
      <path fill="#47d8c7" stroke="#161328" stroke-width="3" stroke-linejoin="round" d="M2 2L31 14L2 26L9 14Z"/>
      <path fill="#d8fff8" d="M6 5L26 14L11 13Z"/>
    </svg>
    <span class="range"></span>
    <svg class="chevron pulse" viewBox="0 0 28 18">
      <path fill="#47d8c7" stroke="#161328" stroke-width="2.6" stroke-linejoin="round" d="M2 2L14 8L26 2L14 16Z"/>
    </svg>
  </div>`

const two = n=>String(n).padStart(2,'0')
export const time = n=>Math.floor(n/6000)+':'+two(Math.floor(n/100)%60)+'.'+two(n%100)
export const gap = n=>(n>0?'+':n<0?'\u2212':'')+(Math.abs(n)/100).toFixed(2)
// Change a label's words in place. Setting textContent swaps its text node
// for a new one, and a node put into the page makes every body:has() rule
// restyle the whole page: with the clock and the distance, every frame.
export const text = (node,value)=>{
  if (node.textContent===value) return
  const words=node.firstChild
  if (value && words?.nodeType===3 && words.data && !words.nextSibling) words.data=value
  else node.textContent=value
}

// When the run last arrived on the summit, on the run's own clock. A new
// arrival is what brings the board's best back on the summit for a while.
let arrival = null
export const arrived = ()=>arrival

// What the corner by the map shows: the clock in a run, at its finish and
// as it is called off ('clock'); on the start with the clock waiting
// ('ready'); anywhere else, free roam ('roam'), where R starts the course.
export function mode({state}) {
  if (state==='run' || state==='done' || state==='left') return 'clock'
  return state==='ready' ? 'ready' : 'roam'
}
// The words for it.
export const modeWords = shown=>shown==='ready' ? 'Ready' : shown==='roam' ? 'Free roam' : ''

function note(run) {
  const {state,mark,elapsed,best}=run
  if (state==='left') return 'Free roam'
  if (state==='run' && run.t-run.missed < 2.5 && run.missed > run.passed) return 'Missed: turn back'
  if (state==='run' && mark<=1 && elapsed<4) return best ? 'Best  '+time(best.at(-1)) : 'Hit the checkpoints'
  return ''
}

export function hud(blocks,water,north) {
  const root = document.createElement('aside')
  let controls = null
  root.className='ink-route'
  root.setAttribute('aria-label','Race')
  root.innerHTML=markup
  const get = s=>root.querySelector(s)
  const watch=get('.watch'),leg=get('.leg'),total=get('.total'),timer=get('time'),caption=get('.note')
  const split=get('.split'),hint=get('.hint')
  const label=get('.mode'),word=get('.mode b')
  const named=get('.hint .city')
  const calm=matchMedia('(prefers-reduced-motion: reduce)')
  let fade=0
  const tip=get('.tip'),arrow=get('.tip .arrow'),range=get('.range')
  const ghost=get('.quill').cloneNode(true)
  tip.insertBefore(ghost,range)
  const local = new Vector3(), head = new Vector3(), feet = new Vector3()
  const map = minimap(root,blocks,water,north)
  document.body.append(root)

  // On a touch screen keep the pointer and its distance off the controls
  // and the map: slide it up off the stick and buttons, down off the pause
  // button and the map, still pointing the same way. On any screen, keep
  // it off the strip of controls while that shows, and off the count of
  // who is playing (live.js).
  const zone=Object.assign([],{at:-1e9})
  function clear() {
    const thumbs=tip.classList.contains('thumbs')
    const strip=controls?.querySelector('.play:not([hidden]) .cue:not([hidden])')
    const cue=strip && +getComputedStyle(strip).opacity>.05 ? strip.getBoundingClientRect() : null
    const pill=document.querySelector('.ink-live.on .chip'),live=pill&&getComputedStyle(pill).visibility==='visible'?pill.getBoundingClientRect():null
    // The city's name and Course beside it, as one.
    const city=document.querySelector('.ink-city.on'),place=city&&getComputedStyle(city).visibility==='visible'?city.getBoundingClientRect():null
    const own=!label.hidden ? label.getBoundingClientRect() : null
    const near=[cue,live,place,own].filter(r=>r?.width)
    if (!thumbs && !near.length) { if (shift) tip.style.setProperty('--dy','0px'); shift=0; return }
    // The controls move only on a resize or under a thumb: measure them
    // about once a second, leaving out a stick that follows the thumb.
    const now=performance.now()
    if (!thumbs) zone.length=0, zone.at=-1e9
    else if (zone.width!==innerWidth || zone.height!==innerHeight || now-zone.at>1000) {
      zone.length=0
      zone.width=innerWidth; zone.height=innerHeight; zone.at=now
      for (const node of controls.querySelectorAll(':is(.stick:not(.moving),[data-hold],.pause)'))
        zone.push(node.getBoundingClientRect())
      if (!map.canvas.hidden) zone.push(map.canvas.getBoundingClientRect())
    }
    tip.style.setProperty('--dy','0px')
    const box=tip.getBoundingClientRect()
    let dy=0
    for (let pass=0;pass<2;pass++) for (const r of [...zone,...near]) {
      if (!r.width || r.right<box.left-6 || r.left>box.right+6) continue
      const top=box.top+dy, bottom=box.bottom+dy
      if (bottom<r.top-6 || top>r.bottom+6) continue
      dy=r.top+r.bottom>innerHeight ? r.top-6-box.bottom : r.bottom+6-box.top
    }
    shift=dy
    tip.style.setProperty('--dy',Math.round(dy)+'px')
  }
  let shift=0

  // Keep the direction to the next column on screen, including directly
  // behind the camera. With the light in sight the pointer disappears.
  function guide(camera,target,motor,ready=false) {
    if (!target) { tip.hidden=true; return }
    const {point}=target
    const d=camera.position.distanceTo(point)
    const projection=camera.projectionMatrix.elements
    local.copy(point).applyMatrix4(camera.matrixWorldInverse)
    let x=local.x*projection[0], y=-local.y*projection[5]
    const inView=local.z<0 && Math.abs(x)<-.91*local.z && Math.abs(y)<-.88*local.z
    // How big the checkpoint looks: its radius as a share of half the
    // picture's height. Big and in plain sight, it needs no marker. Small,
    // far, or behind a building, a chevron and the distance sit over it.
    const size=(target.r||0)*projection[5]/Math.max(.001,-local.z)
    const seen=!motor || motor.cast(camera.position,point,.03)>d-.4
    // On the summit the tag stays on the first one and says how far down
    // it is, so it reads as a dive and not as a target up in the sky.
    tip.hidden=!ready && inView && seen && size>.14
    if (tip.hidden) return
    tip.classList.toggle('mark',inView && !ready)
    if (inView && !ready) y-=Math.min(size,.5)*-local.z
    if (local.z>0) {
      x+=Math.sign(x||1)*local.z
      y*=.23
    }
    const scale=inView ? -local.z : Math.max(.0001,Math.hypot(x/.83,y/.69))
    const px=.5+.5*x/scale
    let py=.5+.5*y/scale
    // The marker over a small sphere never sits on Rook: when the sphere is
    // behind him, it goes above his head.
    if (inView && !ready && motor) {
      head.copy(motor.position).y+=2.6
      feet.copy(motor.position).y-=.3
      head.project(camera); feet.project(camera)
      const hx=.5+.5*head.x, top=.5-.5*head.y, bottom=.5-.5*feet.y
      const wide=70/Math.max(1,innerWidth), tall=80/Math.max(1,innerHeight)
      if (head.z<1 && Math.abs(px-hx)<wide && py>top && py-tall<bottom) py=top-.01
    }
    tip.style.setProperty('--x',px*100+'%')
    tip.style.setProperty('--y',py*100+'%')
    controls ??= document.querySelector('.ink-controls')
    tip.classList.toggle('thumbs',!!controls?.classList.contains('touch'))
    tip.classList.toggle('by-watch',px*innerWidth<246)
    tip.classList.toggle('by-clock',px*innerWidth>innerWidth-246)
    tip.classList.toggle('past',inView)
    tip.classList.toggle('ready',ready && inView)
    arrow.style.display=inView?'none':''
    ghost.style.display=inView?'':'none'
    if (!inView) arrow.style.transform='rotate('+Math.atan2(y,x*camera.aspect)+'rad)'
    clear()
    const meters=motor ? motor.position.distanceTo(point) : d
    const drop=motor ? Math.round(motor.position.y-point.y) : 0
    text(range,ready && drop>20 ? '\u2193 '+drop+' m' : Math.round(meters)+' m')
  }

  // `others`: the crowd, if there is one, for the map (minimap.js).
  function draw(camera,run,others) {
    root.hidden=false
    const {state,mark,elapsed,course,best,legs,splits,t,passed}=run
    const shown=mode(run), racing=shown==='clock'
    watch.hidden=!racing
    if (label.hidden!==racing) label.hidden=racing
    if (!racing) {
      text(word,modeWords(shown))
      if (label.classList.contains('ready')!==(shown==='ready')) label.classList.toggle('ready')
    }
    if (run.hint) {
      const name=run.named?.() || cityName()
      text(named,name)
      if (named.classList.contains('long')!==name.length>14) named.classList.toggle('long')
    }
    // The card goes at once, for whatever reads it, and fades out on screen.
    if (hint.hidden!==!run.hint) {
      hint.hidden=!run.hint
      clearTimeout(fade)
      hint.classList.toggle('fading',!run.hint && !calm.matches)
      if (!run.hint) fade=setTimeout(()=>hint.classList.remove('fading'),650)
    }
    if (state==='ready') arrival=passed
    // The map during a race, and in free roam the city alone, with no
    // marks of the course. None on the results.
    const mapped=state==='ready' || state==='run' || run.roaming
    map.canvas.hidden=!mapped
    root.classList.toggle('mapped',mapped)
    if (mapped) map.draw(run,camera,t,!run.roaming,others)
    if (!racing) { guide(camera,state==='ready' ? course[mark] : null,run.motor,state==='ready'); return }
    const done=state==='done'
    text(leg,done ? (run.record?'New best':'Finish') : (legs.find(l=>l.end>=mark)||legs.at(-1)).name)
    text(total,mark+' / '+course.length)
    const clock=done ? splits.at(-1) : Math.round(elapsed*100)
    timer.classList.toggle('long',clock>=60000)
    text(timer,time(clock))
    // Against your best run, at the ring just passed: green ahead, red behind.
    // Nothing on a first run, so there is only ever one clock.
    const i=splits.length-1
    const delta=i>=0 && best && !(done && run.record) ? splits[i]-best[i] : null
    const fresh=delta!==null && state!=='left' && (done || t-passed<2.6)
    split.hidden=!fresh
    if (fresh) {
      split.classList.toggle('ahead',delta<0)
      split.classList.toggle('behind',delta>0)
      text(split,gap(delta))
    }
    text(caption,note(run))
    guide(camera,state==='run' ? course[mark] : null,run.motor)
  }
  return {draw,hide(){root.hidden=true},dispose(){root.remove()}}
}
