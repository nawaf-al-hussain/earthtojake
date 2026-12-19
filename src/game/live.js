import { cities, mapName, chooseMap } from '../map.js'

// How many are playing right now, in a small pill in the top-right corner:
// a red dot, the number and "playing". It asks the Worker every thirty seconds
// while the tab is on show. On arrival it reads in full, then folds to
// the dot and the number a few seconds in, or sooner as the first-visit
// line on the summit goes or the race clock comes up. Below 100 players,
// or while the number cannot be had, it reads "Multiplayer" instead, in
// full. Either way it is there while the HUD is up, from the first answer,
// and a click or a tap opens the Multiplayer panel. It asks for a number
// and sends nothing.

// Fewer than this and the pill shows no number.
export const floor = 100
// How often to ask, while the tab is on show. Every open tab asks, so this
// sets most of the Worker's requests; twice a minute keeps the number
// current without one from every tab every few seconds.
export const every = 30000
// How long the pill reads in full, at most.
export const hold = 4000
// Once on show, at least this long in full, so the word can be read.
export const least = 1200

export const worth = n => Number.isSafeInteger(n) && n >= floor
// What a screen reader hears: the count where the pill shows it.
export const spoken = n => worth(n) ? n.toLocaleString('en')+' playing now, open multiplayer' : 'Open multiplayer'

// The count, or null when it cannot be had: no database, an error, a slow
// answer or no network. It goes with the site's own cookies, of which the
// game sets none: a page served from behind a sign-in still gets its count.
export async function ask(get = globalThis.fetch) {
  const control = new AbortController()
  const timer = setTimeout(()=>control.abort(),8000)
  try {
    const response = await get('/play/live',{credentials:'same-origin',referrerPolicy:'origin',signal:control.signal})
    if (response.status !== 200) return null
    const data = await response.json()
    return Number.isSafeInteger(data?.live) && data.live >= 0 ? data.live : null
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

// Asks now and every `period` after, only while the page is on show: hidden,
// it stops; on show again, it asks at once. Each answer goes to `emit`.
export function poll(read, emit, {page = document, wait = setTimeout, stop = clearTimeout, period = every} = {}) {
  let timer = 0, asking = false, ended = false
  async function tick() {
    timer = 0
    if (page.hidden || asking || ended) return
    asking = true
    const n = await read()
    asking = false
    if (ended) return
    emit(n)
    if (!page.hidden) timer = wait(tick,period)
  }
  function seen() {
    if (page.hidden) { stop(timer); timer = 0 }
    else if (!timer) tick()
  }
  page.addEventListener('visibilitychange',seen)
  tick()
  return {
    end() { ended = true; stop(timer); timer = 0; page.removeEventListener('visibilitychange',seen) },
    get waiting() { return !!timer }
  }
}

// When the pill folds. `step(ms, intro, racing)` is told the time it has
// been on show since the last call, whether the first-visit line is up and
// whether the race clock is, and says whether the pill still reads in full.
// It folds after `hold`, or as that line goes if it has been read for
// `least`, or at once when the clock comes up, which needs the room.
// Folded, it stays folded.
export function fold({hold:full = hold, least:min = least} = {}) {
  let shown = 0, seen = false, folded = false
  return {
    step(ms, intro, racing) {
      if (folded) return false
      shown += ms
      if (intro) seen = true
      if (racing || shown >= full || shown >= min && seen && !intro) folded = true
      return !folded
    },
    get folded() { return folded }
  }
}

const style = `
.ink-live, button.ink-live {
  --top:env(safe-area-inset-top,0px);
  --right:env(safe-area-inset-right,0px);
  position:fixed;
  /* One row at the top right: this count, then the pills (below), whose
     width citySwitch keeps in --pills, then Pause, and on a touch screen
     Discord before it. */
  z-index:3;
  top:calc(var(--top) + 12px);
  right:calc(var(--right) + 20px + var(--pills,120px));
  display:flex;
  align-items:center;
  justify-content:flex-end;
  min-height:44px;
  margin:0;
  padding:0;
  border:0;
  background:none;
  color:#fff3dc;
  font:italic 800 17px/1 'Barlow Condensed',sans-serif;
  letter-spacing:.02em;
  text-transform:uppercase;
  cursor:pointer;
  pointer-events:auto;
  touch-action:manipulation;
  -webkit-tap-highlight-color:transparent;
  user-select:none;
  -webkit-user-select:none;
  opacity:0;
  visibility:hidden;
  transition:opacity .45s ease,visibility 0s .45s;
}
.ink-live.on {opacity:1;visibility:visible;transition:opacity .45s ease}
.ink-live .chip {
  display:flex;
  align-items:center;
  padding:8px 13px 8px 11px;
  border-radius:999px;
  background:rgba(21,19,42,.72);
  box-shadow:0 2px 10px rgba(0,0,0,.25);
  white-space:nowrap;
  transition:background .15s;
}
.ink-live:focus {outline:none}
.ink-live:focus-visible .chip {outline:2px solid #ef6161;outline-offset:3px}
@media (hover:hover) {.ink-live:hover .chip {background:rgba(21,19,42,.9)}}
.ink-live .dot {
  flex:none;
  width:8px;
  height:8px;
  margin-right:8px;
  border-radius:50%;
  background:#ff4d5e;
  box-shadow:0 0 0 3px rgba(255,77,94,.28);
  animation:ink-live 1.6s ease-in-out infinite;
}
@keyframes ink-live {50% {box-shadow:0 0 0 5px rgba(255,77,94,.08)}}
/* The number rolls: the old one slides out as the new one slides in, in a
   window one line tall. Figures of one width keep the pill from twitching. */
.ink-live .n {
  position:relative;
  display:block;
  height:1.06em;
  overflow:hidden;
  padding-right:.1em;
  margin-right:-.1em;
  font-variant-numeric:tabular-nums;
}
.ink-live .n b {display:block;font:inherit;line-height:1.06;transition:transform .38s cubic-bezier(.2,.8,.2,1)}
.ink-live .n b.out {position:absolute;left:0;top:0}
.ink-live .word {
  display:block;
  overflow:hidden;
  margin-left:.3em;
  transition:max-width .6s ease,margin-left .6s ease,opacity .45s ease;
}
.ink-live.folded .word {max-width:0!important;margin-left:0;opacity:0}
/* Below the floor, or with no count: the dot and "Multiplayer", never
   folded, on any screen. */
.ink-live .name {display:none}
.ink-live.named :is(.n,.word) {display:none}
.ink-live.named .name {display:block}
/* On a phone it is the dot and the number from the start. */
@media (max-width:699px) {
  body:not(:has(>#open-full)) .ink-live .word {display:none}
}
/* Pause, and Discord on a touch screen, end the row as round pills (below). */
body:not(:has(>#open-full)) .ink-live {right:calc(var(--right) + 59px + var(--pills,120px))}
body:has(.ink-controls.touch):not(:has(>#open-full)) .ink-live {right:calc(var(--right) + 96px + var(--pills,120px))}
/* A touch screen: a little smaller. The button is 44px tall for a thumb;
   the pill sits in it. */
body:has(.ink-controls.touch) .ink-live {font-size:15px}
body:has(.ink-controls.touch) .ink-live .chip {padding:7px 11px 7px 10px}
body:has(.ink-controls.touch) .ink-live .dot {margin-right:7px}
/* In a frame the link to the full game holds the corner and the pause button
   moves below it (controls.css): the pill goes under the pause button, on any
   device. */
body:has(>#open-full) .ink-live {top:calc(var(--top) + 97px);right:calc(var(--right) + 14px);font-size:15px}
body:has(>#open-full) .ink-live .chip {padding:7px 11px 7px 10px}
@media (max-width:419px) {
  body:has(>#open-full) .ink-live {top:calc(var(--top) + 49px);right:calc(var(--right) + 48px)}
}
/* A narrow frame: the race clock and its notes (routes/hud.js) reach over to
   the pill, which gives way to them during a run. */
@media (max-width:384px) {
  body:has(>#open-full):has(.ink-route .watch:not([hidden])) .ink-live {opacity:0;visibility:hidden}
}
/* The X card's own size is too short for a pill under the pause button: the
   jump button is there. It goes left of the pause button on the top row,
   which is clear before a run, and gives way to the race clock during one,
   and to the title card while it shows. */
@media (max-width:419px) and (max-height:300px) {
  body:has(>#open-full) .ink-live {top:calc(var(--top) + 6px);right:calc(var(--right) + 94px)}
  body:has(>#open-full):has(.ink-route .watch:not([hidden])) .ink-live,
  body:has(>#open-full):has(.ink-route .hint:not([hidden])) .ink-live {opacity:0;visibility:hidden}
}
/* A short frame (a phone on its side) has the jump button high on the right:
   the pill goes beside Pause, to its left. */
@media (max-height:575px) and (min-width:420px) {
  body:has(>#open-full) .ink-live {top:calc(var(--top) + 51px);right:calc(var(--right) + 66px)}
}
@media (prefers-reduced-motion:reduce) {
  .ink-live,.ink-live.on,.ink-live .word,.ink-live .n b {transition:none}
  .ink-live .dot {animation:none}
}

/* The course list: a pill at the top of the right edge, right of the count
   and over the pause button, with the course raced now, the city's name on its own
   course. It opens to every course: each
   city's own, then the community's (courses/pick.js). Not in a frame: the
   full game has it. */
.ink-city {
  --top:env(safe-area-inset-top,0px);
  --right:env(safe-area-inset-right,0px);
  position:fixed;
  z-index:4;
  top:calc(var(--top) + 12px);
  right:calc(var(--right) + 14px);
  display:flex;
  align-items:flex-start;
  gap:6px;
  font:italic 800 17px/1 'Barlow Condensed',sans-serif;
  letter-spacing:.02em;
  text-transform:uppercase;
  color:#fff3dc;
  user-select:none;
  -webkit-user-select:none;
  opacity:0;
  visibility:hidden;
  transition:opacity .45s ease,visibility 0s .45s;
}
.ink-city.on {opacity:1;visibility:visible;transition:opacity .45s ease}
.ink-city button {
  display:flex;
  align-items:center;
  min-height:44px;
  margin:0;
  padding:0;
  border:0;
  background:none;
  color:inherit;
  font:inherit;
  letter-spacing:inherit;
  text-transform:inherit;
  cursor:pointer;
  pointer-events:auto;
  touch-action:manipulation;
  -webkit-tap-highlight-color:transparent;
}
.ink-city button:focus {outline:none}
.ink-city .chip {
  display:flex;
  align-items:center;
  gap:7px;
  padding:8px 11px 8px 13px;
  border-radius:999px;
  background:rgba(21,19,42,.72);
  box-shadow:0 2px 10px rgba(0,0,0,.25);
  white-space:nowrap;
  transition:background .15s;
}
.ink-city .chip svg {width:11px;height:8px;fill:#ffbd75;transition:transform .2s}
.ink-city .toggle .name {max-width:min(240px,calc(100vw - 238px));overflow:hidden;text-overflow:ellipsis}
.ink-city .toggle[aria-expanded="true"] .chip svg {transform:rotate(180deg)}
.ink-city .toggle:focus-visible .chip {outline:2px solid #ef6161;outline-offset:3px}
@media (hover:hover) {.ink-city .toggle:hover .chip {background:rgba(21,19,42,.9)}}
/* The list hangs under the pills, out of their row, styled here with them,
   before its rows arrive: no pill moves as it opens. */
.ink-city .courses {
  position:absolute;
  top:calc(100% + 2px);
  right:0;
  width:min(360px,calc(100vw - 28px - var(--right)));
  max-height:min(70vh,calc(100vh - var(--top) - 76px));
  overflow-y:auto;
  overscroll-behavior:contain;
  padding:5px;
  border-radius:14px;
  background:rgba(21,19,42,.92);
  box-shadow:0 2px 10px rgba(0,0,0,.25);
  font:500 15px/1.2 Barlow,sans-serif;
  letter-spacing:0;
  text-transform:none;
  pointer-events:auto;
}
.ink-city .courses[hidden] {display:none}
.ink-city .courses h3 {margin:8px 10px 4px;font:italic 800 14px/1 'Barlow Condensed',sans-serif;letter-spacing:.04em;
  text-transform:uppercase;color:#c9b8a6}
.ink-city .courses .row {
  display:grid;
  grid-template-columns:26px minmax(0,1fr) auto;
  align-items:center;
  gap:8px;
  width:100%;
  min-height:46px;
  padding:4px 10px;
  border-radius:9px;
  text-align:left;
}
.ink-city .courses .row + .row {border-top:1px solid rgba(255,243,220,.08)}
.ink-city .courses .rank {font:italic 800 17px/1 'Barlow Condensed',sans-serif;color:#c9b8a6;font-variant-numeric:tabular-nums}
.ink-city .courses .what {display:flex;flex-direction:column;gap:2px;min-width:0}
.ink-city .courses .what .name {overflow:hidden;text-overflow:ellipsis;white-space:pre;font-weight:600}
.ink-city .courses .by {overflow:hidden;text-overflow:ellipsis;white-space:pre;font-size:13px;color:#c9b8a6}
.ink-city .courses .done {display:flex;flex-direction:column;align-items:flex-end;gap:4px;font:italic 800 14px/1 'Barlow Condensed',sans-serif;
  text-transform:uppercase;white-space:nowrap;color:#c9b8a6;font-variant-numeric:tabular-nums}
.ink-city .courses .best {font-size:18px;color:#fff3dc}
.ink-city .courses .best small {font-size:13px;color:#c9b8a6}
.ink-city .courses .row[aria-checked="true"] {background:rgba(255,189,117,.16)}
.ink-city .courses .row[aria-checked="true"] :is(.name,.rank,.best,.count) {color:#ffbd75}
.ink-city .courses :is(.row,.act):focus-visible {outline:2px solid #ef6161;outline-offset:-2px}
@media (hover:hover) {.ink-city .courses :is(.row,.act):hover {background:rgba(255,243,220,.1)}}
.ink-city .courses .note {margin:6px 10px 8px;color:#e8dccb;font-size:14px}
.ink-city .courses .act {justify-content:center;width:calc(100% - 10px);margin:2px 5px 6px;padding:0 12px;border-radius:9px;
  background:rgba(255,243,220,.12);font:italic 800 16px/1 'Barlow Condensed',sans-serif;letter-spacing:.02em;text-transform:uppercase}
/* Pause ends the row, a pill of the same make and height, round: on a
   desktop 33px, 6px from the course list, in the corner. There Discord sits
   bottom right instead, just right of "Made with RenderBoy" and of its
   height (screen.css). */
body:not(:has(>#open-full)) .ink-city {right:calc(var(--right) + 53px)}
body:not(:has(>#open-full)) .ink-city .toggle .name {max-width:min(240px,calc(100vw - 277px))}
body:not(:has(>#open-full)) .ink-controls:not(.touch) .corner {top:calc(var(--top) + 17.5px)}
.ink-controls:not(.touch) .corner :is(button,a) {
  width:33px;
  height:33px;
  opacity:1;
  color:#fff3dc;
  border-radius:50%;
  background:rgba(21,19,42,.72);
  box-shadow:0 2px 10px rgba(0,0,0,.25);
  transition:background .15s;
}
.ink-controls:not(.touch) .corner .rim {display:none}
@media (hover:hover) {.ink-controls:not(.touch) .corner :is(button,a):hover {background:rgba(21,19,42,.9)}}
body:not(:has(>#open-full)) .ink-controls:not(.touch) .corner .discord {
  position:fixed;
  top:auto;
  right:calc(var(--right) + 14px);
  bottom:calc(env(safe-area-inset-bottom,0px) + 12px);
  width:34px;
  height:34px;
}
body:has(.ink-controls.touch) .ink-city {font-size:15px}
body:has(.ink-controls.touch) .ink-city .chip {padding:7px 10px 7px 11px}
/* A touch screen: 30px pills, as tall as its chips, each in a 40x44 target
   for a thumb, at the same right edge. */
body:has(.ink-controls.touch):not(:has(>#open-full)) .ink-controls .corner {top:calc(var(--top) + 12px);right:calc(var(--right) + 9px);gap:0}
body:has(.ink-controls.touch):not(:has(>#open-full)) .ink-city {right:calc(var(--right) + 90px)}
body:has(.ink-controls.touch):not(:has(>#open-full)) .ink-city .toggle .name {max-width:min(240px,calc(100vw - 314px))}
body:not(:has(>#open-full)) .ink-controls.touch .corner :is(button,a) {width:40px;height:44px;opacity:1;color:#fff3dc;isolation:isolate}
body:not(:has(>#open-full)) .ink-controls.touch .corner .rim {display:none}
body:not(:has(>#open-full)) .ink-controls.touch .corner :is(button,a) svg:last-child {width:16px;height:16px}
body:not(:has(>#open-full)) .ink-controls.touch .corner :is(button,a)::before {
  content:'';
  position:absolute;
  z-index:-1;
  inset:7px 5px;
  border-radius:50%;
  background:rgba(21,19,42,.72);
  box-shadow:0 2px 10px rgba(0,0,0,.25);
}
body:not(:has(>#open-full)) .ink-controls.touch .corner .down::before {background:rgba(21,19,42,.9)}
/* A narrow screen, beside the map: the count goes beside Discord, and the
   course list wraps under the row, at its right edge, where a name has its
   room. */
@media (max-width:599px) and (min-height:481px),(max-width:599px) and (max-aspect-ratio:1499/1000) {
  body:not(:has(>#open-full)) .ink-live {right:calc(var(--right) + 53px)}
  body:has(.ink-controls.touch):not(:has(>#open-full)) .ink-live {right:calc(var(--right) + 90px)}
  body:not(:has(>#open-full)) .ink-city,
  body:has(.ink-controls.touch):not(:has(>#open-full)) .ink-city {top:calc(var(--top) + 56px);right:calc(var(--right) + 14px)}
  body:not(:has(>#open-full)) .ink-city .toggle .name,
  body:has(.ink-controls.touch):not(:has(>#open-full)) .ink-city .toggle .name {max-width:min(240px,calc(100vw - 170px))}
}
/* A short one, or one on its side: the title card leans left of the row. */
@media (max-height:350px) and (min-width:420px),(max-height:480px) and (min-aspect-ratio:3/2) {
  body:has(.ink-controls.touch):not(:has(>#open-full)) .ink-live .word {display:none}
  body:has(.ink-controls.touch):not(:has(>#open-full)) .ink-route .hint {left:calc(50% - 70px)}
}
/* There the title card needs the count's place on the smallest. */
@media (max-height:350px) and (min-width:420px) and (max-width:699px),(max-height:480px) and (min-aspect-ratio:3/2) and (max-width:899px) {
  body:has(.ink-controls.touch):not(:has(>#open-full)):has(.ink-route .hint:not([hidden])) .ink-live {opacity:0;visibility:hidden}
}
body:has(>#open-full) .ink-city {display:none}
@media (prefers-reduced-motion:reduce) {
  .ink-city,.ink-city.on,.ink-city .chip,.ink-city .chip svg {transition:none}
}
`

export function livePill({open, read = ask, page = document} = {}) {
  const root = document.createElement('button')
  root.type = 'button'
  root.className = 'ink-live'
  const sheet = document.createElement('style')
  sheet.textContent = style
  document.head.append(sheet)
  root.innerHTML = `<span class="chip" aria-hidden="true"><i class="dot"></i>`+
    `<span class="n"><b></b></span><span class="word">Playing</span><span class="name">Multiplayer</span></span>`
  const number = root.querySelector('.n'), word = root.querySelector('.word')
  const calm = matchMedia('(prefers-reduced-motion: reduce)')
  let count = null, answered = false, on = false, visible = false, last = 0
  const folding = fold()
  root.classList.add('named')
  root.setAttribute('aria-label',spoken(null))
  document.body.append(root)

  root.addEventListener('click',e=>{
    e.preventDefault()
    // The focus leaves, so Space jumps again after the board.
    root.blur()
    open?.()
  })

  // A new number rolls in from below as it rises, from above as it falls.
  function write(n) {
    const text = n.toLocaleString('en')
    const current = number.querySelector('b:not(.out)')
    if (current.textContent === text) return
    for (const old of number.querySelectorAll('b.out')) old.remove()
    // From the word to a number, it does not roll.
    if (!visible || calm.matches || !current.textContent || root.classList.contains('named')) { current.textContent = text; return }
    const rise = n > Number(current.textContent.replace(/,/g,'')) ? 1 : -1
    const next = document.createElement('b')
    next.textContent = text
    next.style.transform = `translateY(${rise*100}%)`
    current.classList.add('out')
    number.append(next)
    void next.offsetHeight
    current.style.transform = `translateY(${-rise*100}%)`
    next.style.transform = 'translateY(0)'
    setTimeout(()=>current.remove(),420)
  }

  function paint() {
    const show = on && answered
    if (show !== visible) root.classList.toggle('on',visible = show)
    if (!visible && root === document.activeElement) root.blur()
  }

  const asking = poll(read,n=>{
    count = n
    answered = true
    if (worth(n)) write(n)
    root.setAttribute('aria-label',spoken(n))
    root.classList.toggle('named',!worth(n))
    paint()
  },{page})

  // Called every frame, `allowed` while the HUD is up, paused or not.
  // Touches the page only when something changes. The seconds in
  // full count only while the pill is on show.
  function show(allowed) {
    const now = performance.now(), was = visible
    on = !!allowed
    paint()
    const hud = document.querySelector('.ink-route:not([hidden])')
    if (visible && worth(count) && !folding.folded && !folding.step(was ? Math.min(1000,now-last) : 0,
      !!hud?.querySelector('.hint:not([hidden])'),!!hud?.querySelector('.watch:not([hidden])'))) {
      // From the word's own width, so the fold moves from its first frame.
      if (word.scrollWidth) word.style.maxWidth = word.scrollWidth+'px'
      void word.offsetWidth
      root.classList.add('folded')
    }
    last = now
  }

  return {show, node:root,
    get count() { return count },
    get folded() { return folding.folded },
    end() { asking.end(); root.remove(); sheet.remove() }}
}

// The city switcher (styled above): the city's name, which opens to the
// two cities. Choosing the other one loads it, which ends a run under way;
// the choice is kept as the player's last city. `show(allowed)`: while the
// HUD is up, in play and on the pause card, where the menu keeps it in
// reach (main.js).
const caret = '<svg viewBox="0 0 11 8" aria-hidden="true"><path d="M0 0h11L5.5 8z"/></svg>'

// `courses`: {load() (the community's list, courses/pick.js, fetched the
// first time the list opens), host (what the list chooses with: {current()
// (the course raced now, {code, id}, or null on the city's own), main() (the
// city's own course), race(course), make()})}. `choose`: off to the other
// city, on its own course.
export function citySwitch({current = mapName, choose = chooseMap, courses = null} = {}) {
  const here = cities.find(c=>c.name === current) ?? cities[0]
  const root = document.createElement('nav')
  root.className = 'ink-city'
  root.setAttribute('aria-label','Courses')
  root.innerHTML = `<button type="button" class="toggle" aria-haspopup="menu" aria-expanded="false">`+
    `<span class="chip"><span class="name"></span>${caret}</span></button>`+
    `<div class="courses" role="menu" aria-label="Courses" hidden><h3>Main courses</h3>${cities.map(c=>
      `<button type="button" class="row" role="menuitemradio" data-city="${c.name}" aria-checked="false">`+
      `<span class="rank">★</span><span class="what"><span class="name"></span><span class="by">Default</span></span>`+
      `<span class="done"></span></button>`).join('')}${courses ? '<div class="community"></div>' : ''}</div>`
  for (const c of cities) root.querySelector(`[data-city="${c.name}"] .name`).textContent = c.label
  const toggle = root.querySelector('.toggle'), label = toggle.querySelector('.name')
  const list = root.querySelector('.courses'), community = root.querySelector('.community')
  let visible = false, picker = null, titled = null
  document.body.append(root)
  name(null)
  // The count stands left of the pills (styled above).
  const sized = globalThis.ResizeObserver && new ResizeObserver(()=>{
    if (root.offsetWidth) document.documentElement.style.setProperty('--pills',root.offsetWidth+'px')
  })
  sized?.observe(root)

  // The pill's words: the course raced now, or the city's own.
  function name(title) {
    const text = title || here.label
    if (text === titled) return
    titled = text
    label.textContent = text
    toggle.setAttribute('aria-label','Course: '+text+', choose a course')
  }
  function open(on, focus) {
    list.hidden = !on
    root.classList.toggle('open',!!on)
    toggle.setAttribute('aria-expanded',String(!!on))
    if (on) {
      const now = courses?.host.current() ?? null
      for (const row of list.querySelectorAll('[data-city]')) row.setAttribute('aria-checked',String(!now && row.dataset.city === here.name))
      if (courses) {
        picker ??= courses.load().then(m=>m.picker(community,courses.host,()=>open(false))).catch(()=>{ picker = null })
        picker.then(p=>{ if (!list.hidden && p) p.open() })
      }
      if (focus) list.querySelector('[aria-checked="true"],button')?.focus()
    }
    // The focus leaves, so Space jumps again.
    if (!on && root.contains(document.activeElement)) document.activeElement.blur()
  }
  toggle.addEventListener('click',e=>{
    e.preventDefault()
    open(list.hidden,e.detail === 0)
    if (e.detail) toggle.blur()
  })
  // A city's own course: here, from its start; the other city's, there.
  list.addEventListener('click',e=>{
    const row = e.target.closest('[data-city]')
    if (!row) return
    e.preventDefault()
    open(false)
    if (row.dataset.city !== here.name) choose(row.dataset.city)
    else courses?.host.main()
  })
  // Escape closes an open list, wherever the focus is, and does not pause
  // nor reach anything else first.
  addEventListener('keydown',e=>{
    if (e.key !== 'Escape' || list.hidden) return
    e.preventDefault()
    e.stopPropagation()
    open(false)
  },{capture:true})
  // A tap or click anywhere else closes it.
  addEventListener('pointerdown',e=>{ if (root.classList.contains('open') && !root.contains(e.target)) open(false) },{capture:true})

  function show(allowed) {
    const on = !!allowed
    if (on === visible) return
    root.classList.toggle('on',visible = on)
    if (!on) open(false)
  }
  return {show, open, name, node:root, get city() { return here.name }, end() { root.remove() }}
}
