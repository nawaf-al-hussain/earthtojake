import './controls.css'
import { icon, ring, DISCORD } from './ink.js'
import { form } from '../signup.js'
import { markup as menuCard, key, SETTINGS, spoken, offered } from './menu.js'
import { keeper } from './keep.js'

const touch = (role, label) => `
  <button data-hold="${role}" type="button" aria-label="${label}">
    ${ring}${icon(role)}
  </button>`

function markup(options) {
  return `
    <div class="play">
      <div class="cue">
        <div class="keys">
          <span>${key('WASD')} Move</span>
          <span>${key('Shift')} Sprint</span>
          <span>${key('E')} Hold to swing</span>
          <span>${key('Space')} Jump</span>
          <span>${key('Q')} Dive</span>
          <span class="roomy">${key('F')} Face checkpoint</span>
          <span class="menu-key">${key('Esc')} Menu</span>
        </div>
        <div class="gamepad">
          <span>${key('A')} Jump</span>
          <span>${key('RT')} Hold to swing</span>
          <span class="menu-key">${key('Menu')} <i>for</i> Restart</span>
        </div>
      </div>
      <div class="pad">
        <div class="stick" aria-hidden="true">${ring}<i></i></div>
        ${touch('jump','Jump')}${touch('dive','Dive')}${touch('grip','Hold and drag to swing')}
      </div>
      <output></output>
    </div>
    <div class="corner">
      <a class="discord" href="${DISCORD}" target="_blank" rel="noopener"
         aria-label="Discord" title="Discord">${ring}${icon('discord')}</a>
      <button class="pause" type="button" data-do="togglePause" aria-label="Pause" title="Pause (Esc)"
              aria-keyshortcuts="P Escape" aria-haspopup="dialog">${ring}${icon('pause')}</button>
    </div>
    <dialog class="card" aria-labelledby="pause-title">
      <article>${menuCard(options)}
      </article>
      <article class="race" tabindex="-1" hidden></article>
      <article class="panel" tabindex="-1" hidden></article>
      <article class="atlas" tabindex="-1" aria-labelledby="atlas-title" hidden></article>
    </dialog>`
}

export function overlay(on, state, invoke, canPulse=false) {
  const root = document.createElement('div')
  root.className = 'ink-controls'
  // What the settings show: the game's state, and whether the page is
  // fullscreen. What this device can do decides which are offered at all.
  const fullActive = () => !!(document.fullscreenElement || document.webkitFullscreenElement)
  const looks = () => ({...state, fullscreen:fullActive()})
  // `rumble`: whether the gamepad in use can rumble, asked of the pad (controls.js).
  let rumbles = () => false
  const device = {pulse:canPulse, fullscreen:!!(document.fullscreenEnabled || document.webkitFullscreenEnabled),
    get rumble(){ return !!rumbles() }}
  const initial = matchMedia('(pointer: coarse)').matches ? 'touch' : 'keys'
  root.innerHTML = markup({signup:__SIGNUP__, state:looks(), device, mode:initial})
  const get = query => root.querySelector(query)
  const menu = get('dialog'), pad = get('.pad'), cue = get('.cue')
  // What stays as it is while paused, such as the city's name (keep.js).
  // The corner's buttons are the game's own: Pause, pressed again, resumes.
  const kept = keeper(menu, document.body), {keep, place} = kept
  const corner = get('.corner')
  keep(corner, undefined, {home:root, pad:false})
  const output = get('output'), base = get('.stick'), knob = get('.stick i')
  const swing = get('[data-hold="grip"] svg:last-child')
  const settings = get('.settings'), full = get('.settings [data-do="fullscreen"]')
  const switches = SETTINGS.map(entry=>[entry,get('.settings [data-do="'+entry.do+'"]')])
  // While paused, the strip again at the foot of the screen for a keyboard
  // or a gamepad, less the keys the card shows itself (controls.css).
  const held = cue.cloneNode(true)
  held.classList.add('held')
  held.setAttribute('aria-hidden','true')
  menu.append(held)
  let mode = initial
  let lastSound = state.sound, lastMusic = state.music, hidden = state.hide, fade, summit = false, shown = false
  const notice = () => {
    output.textContent = state.boundary ? 'City limit · Turn back' : ''
  }
  root.classList.add(mode)
  document.body.append(root)

  // Each switch shows its state: the word under its name, its mark, and
  // for one that is on or off, its pressed state (menu.js).
  function paint() {
    const now = looks()
    for (const [entry,button] of switches) {
      const look = entry.show(now)
      if ('on' in look) button.setAttribute('aria-pressed',String(look.on))
      button.setAttribute('aria-label',spoken(entry,look))
      const word = button.querySelector('b')
      if (word.textContent !== look.value) word.textContent = look.value
      if (button.dataset.icon !== look.icon) {
        button.querySelector('svg').outerHTML = icon(look.icon)
        button.dataset.icon = look.icon
      }
    }
  }
  const showFull = paint
  // The Pause button: while paused, the play mark, named Resume, for it
  // resumes; Pause again in play.
  const pause = get('.corner .pause')
  let lastPaused = false
  function paintPause() {
    if (lastPaused === state.paused) return
    lastPaused = state.paused
    pause.setAttribute('aria-label', lastPaused ? 'Resume' : 'Pause')
    pause.title = lastPaused ? 'Resume (Esc)' : 'Pause (Esc)'
    pause.querySelector('svg:last-child').outerHTML = icon(lastPaused ? 'play' : 'pause')
  }
  const actions = get('.actions'), leaders = get('.actions [data-do="board"]')
  const pauseCard = get('article'), raceCard = get('article.race'), atlasCard = get('article.atlas')
  // A panel the game offers from the menu, the character: offer({label,
  // swatch(), open(panel, back)}) puts its button beside Restart and the
  // Leaderboard, with a round swatch of the CSS background swatch() gives; a
  // tap empties the panel and calls open(panel, back), and the panel takes
  // the menu's place until back() is called. offer(null) takes it away. The
  // results card can open it too, with openPanel('race'), and Back returns
  // there. A panel with a navigate(step) of its own is given the gamepad
  // while it is open, for the steps it takes.
  // A panel offered at another place, offer(item, at), has no button: the
  // game opens it with openPanel(from, at), and with openPanel('play', at)
  // over the game itself, where Escape, B, a click outside and its own
  // close (done) all return to play. open is given where it was opened
  // from as well, open(panel, done, from).
  const entry = get('.actions .entry'), panel = get('article.panel')
  const extras = {entry:null}
  let origin = 'menu', showing = 'entry'
  function swatch() {
    if (extras.entry) entry.querySelector('.swatch').style.background = extras.entry.swatch?.() || ''
  }
  function offer(item, at = 'entry') {
    extras[at] = item || null
    if (at !== 'entry') return
    entry.hidden = !item
    if (item) {
      entry.querySelector('span').textContent = item.label
      swatch()
    }
    arrange()
  }
  function openPanel(from = 'menu', at = 'entry') {
    if (!extras[at]) return
    origin = from
    showing = at
    panel.replaceChildren()
    view('panel')
    extras[at].open(panel, from === 'play' ? () => invoke('togglePause') : back, from)
    if (!panel.contains(document.activeElement)) panel.focus({preventScroll:true})
  }
  // Back from the panel to the menu, with the focus on its button. Escape,
  // B and a click outside the card come here first, and close a list the
  // kept piece has open before anything else. Says whether it went back.
  function back() {
    if (!menu.open) return false
    if (kept.back()) return true
    if (panel.hidden) return false
    if (origin === 'play') return false
    if (origin === 'race') view('race')
    else view('menu',showing === 'entry' ? entry : leaders)
    swatch()
    return true
  }
  // Get Updates, under the options, in a build that has it. Once the
  // address is on the list it says so instead.
  const signup = __SIGNUP__ ? form('menu') : null
  if (signup) get('.news').append(signup.node)
  let raceKeys = null
  // The Leaderboard stands beside Restart when there is one. A setting
  // shows only to the players it is for (a touch screen's own while touch
  // is in use) and where the device can do it. They share one row, or two
  // when there are too many for one: the count sets the columns (controls.css).
  function arrange() {
    leaders.hidden = !state.board
    actions.dataset.n = [...actions.children].filter(b=>!b.hidden).length
    for (const [entry,button] of switches) button.hidden = !offered(entry,mode,device)
    const shown = switches.filter(([,button])=>!button.hidden).length
    settings.dataset.n = shown
    settings.style.setProperty('--n',shown)
  }
  arrange()
  // The dialog shows the pause card, the race's results and leaderboard,
  // the offered panel or the big map. Back on the card, the focus goes to `to`.
  function view(name, to=leaders) {
    menu.classList.toggle('card', name === 'menu')
    raceCard.hidden = name !== 'race'
    panel.hidden = name !== 'panel'
    atlasCard.hidden = name !== 'atlas'
    pauseCard.hidden = name !== 'menu'
    if (name === 'menu' && menu.open) to.focus()
  }
  on(document,'fullscreenchange',showFull)
  on(document,'webkitfullscreenchange',showFull)
  showFull()

  async function fullscreen() {
    if (full.hidden) return
    const doc = document, page = doc.documentElement
    try {
      if (doc.fullscreenElement || doc.webkitFullscreenElement) {
        await (doc.exitFullscreen || doc.webkitExitFullscreen).call(doc)
      } else {
        await (page.requestFullscreen || page.webkitRequestFullscreen).call(page)
      }
    } catch { showFull() }
  }
  on(root,'click',e=>{
    if (e.target === menu) invoke('togglePause')
    else {
      if (e.target.closest('.actions .entry')) return openPanel()
      const hit = e.target.closest('[data-do]'), action = hit?.dataset.do
      if (action) invoke(action,e)
      // The focus leaves the Discord link, so Enter cannot open it again
      // unseen.
      const link = e.target.closest('.corner .discord')
      if (link && e.detail) link.blur()
    }
  })
  on(menu,'cancel',e=>{
    e.preventDefault()
    invoke('togglePause',e)
  })
  function update() {
    get('.play').hidden = state.hide || state.paused
    corner.hidden = state.hide
    if (summit !== state.summit) {
      summit = state.summit
      if (summit && !shown && !state.hide && !state.paused) {
        cue.hidden = false
        cue.classList.remove('done')
        shown = true
      }
    }
    if (state.hide || state.paused) cue.hidden = true
    else if (hidden) {
      cue.hidden = false
      cue.classList.remove('done')
    }
    hidden = state.hide
    if (menu.open !== state.paused) {
      if (state.paused) {
        arrange()
        swatch()
        menu.showModal()
        place()
      }
      else {
        menu.close()
        if (root.contains(document.activeElement)) document.activeElement.blur()
        view('menu')
        place()
      }
    }
    paintPause()
    if (leaders.hidden === state.board) arrange()
    if (state.paused) signup?.paint()
    const {sound} = state, score = lastMusic
    lastMusic = state.music
    paint()
    if (fade && (state.boundary || state.paused || state.hide)) {
      clearTimeout(fade)
      fade = null
    }
    if (!fade) notice()
    if (lastSound !== sound || score !== lastMusic) {
      const said = lastSound !== sound ? 'Sound '+(sound ? 'on' : 'off') : 'Music '+(lastMusic ? 'on' : 'off')
      lastSound = sound
      say(said)
    }
  }
  // A short note at the foot of the screen, in place of the controls strip,
  // such as Sound on. Never over the menu or the city limit. It returns a
  // function that takes this note back early, if it still shows.
  function say(text, time=1300) {
    if (state.paused || state.hide || state.boundary) return () => {}
    cue.hidden = true
    output.textContent = text
    clearTimeout(fade)
    const own = fade = setTimeout(()=>{ fade=null; notice() },time)
    return () => {
      if (fade !== own) return
      clearTimeout(fade)
      fade = null
      notice()
    }
  }
  function activity(device) {
    if (mode !== device) {
      if (mode === 'touch' && pad.querySelector('.down,.moving')) return
      root.classList.replace(mode,device)
      mode = device
      arrange()
      if (mode === 'controller' && !state.paused && !state.hide) {
        cue.hidden = false
        cue.classList.remove('done')
      }
    }
    if (mode !== 'controller') cue.classList.add('done')
  }
  function unplug() {
    if (mode === 'controller') activity(initial)
  }
  function navigate(step) {
    if (!raceCard.hidden) return raceKeys?.(step)
    // A panel's own steps first, where it has them; a step it leaves
    // (false) is the walk's below.
    const own = !panel.hidden && extras[showing]?.navigate
    if (own && own(step) !== false) return
    // The buttons on show, in reading order, on the card or the offered
    // panel: none that is hidden or meant for another kind of player. On
    // the card, the kept piece's too, where it shows, and a link marked
    // for the pad (renderboy.js).
    const card = panel.hidden ? pauseCard : panel
    const more = card === pauseCard ? kept.buttons() : []
    const buttons = [...card.querySelectorAll('button,a[data-pad]'),...more].filter(b=>b.getClientRects().length && getComputedStyle(b).visibility === 'visible')
    if (!buttons.length) return
    const i = Math.max(0,buttons.indexOf(document.activeElement))
    if (!step) return buttons[i].click()
    if (Math.abs(step) === 1) {
      buttons[(i+step+buttons.length)%buttons.length].focus()
      return
    }
    // Up and down: the nearest row of buttons that way, and in it the one
    // nearest across. Past the last row, round to the first. Rows are read
    // from where the buttons sit, so a card in two columns works too.
    const centre = b => {
      const r = b.getBoundingClientRect()
      return {b, x:r.left+r.width/2, y:r.top+r.height/2}
    }
    const here = centre(buttons[i]), sign = Math.sign(step)
    const others = buttons.filter(b=>b !== buttons[i]).map(centre)
    if (!others.length) return
    const ahead = others.filter(o=>(o.y-here.y)*sign > 8)
    const pool = ahead.length ? ahead : others
    const ys = pool.map(o=>o.y)
    const line = sign > 0 ? Math.min(...ys) : Math.max(...ys)
    const row = pool.filter(o=>Math.abs(o.y-line) <= 12)
    row.sort((m,n)=>Math.abs(m.x-here.x)-Math.abs(n.x-here.x))
    row[0].b.focus()
  }
  function stick(x,y,dx,dy,run) {
    if (x === undefined) {
      base.classList.remove('moving','run')
      base.style.transform = knob.style.transform = ''
      return
    }
    base.classList.add('moving')
    base.classList.toggle('run',run)
    base.style.transform = 'translate('+x+'px,'+y+'px)'
    knob.style.transform = 'translate('+dx+'px,'+dy+'px)'
  }
  function aim(x,y) {
    swing.style.transform = 'translate('+x*16+'px,'+y*16+'px)'
  }
  function press(role, pressed) {
    get('[data-hold="'+role+'"]').classList.toggle('down',pressed)
  }
  function dispose() {
    clearTimeout(fade)
    if (menu.open) menu.close()
    root.remove()
  }
  update()
  return {pad, update, say, fullscreen, activity, stick, aim, press, navigate, unplug, dispose, view, offer, openPanel, back, keep,
    // Whether the pause card itself is up: not the results, a board or a panel.
    get card(){return menu.open && !pauseCard.hidden},
    raceCard, atlasCard, set raceKeys(fn){raceKeys=fn}, set rumbles(fn){rumbles=fn; arrange()},
    // Which the dialog shows while it is open: 'menu', 'race', 'panel' or 'atlas'.
    get viewing(){return !menu.open ? null : !pauseCard.hidden ? 'menu' : !raceCard.hidden ? 'race' : !panel.hidden ? 'panel' : 'atlas'},
    get device(){return mode==='controller'?'gamepad':mode==='touch'?'touch':'keyboard'}}
}
