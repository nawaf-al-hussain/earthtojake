// The Print page of the pause menu: every printed effect the game lays over
// the picture and onto the figure, each its own switch, kept in this browser
// (localStorage, as the camera's settings are kept, sense.js). The fourteen
// gains of the print itself (render/look.js: ink, plates, ghost, the
// strokes, the trails, the rest) and three that had no gain before this
// page — the grain, the vignette and the figure's own airborne ink
// (finish.frag, player/edge.js, carried on extra.y/z/w). Above them the seven
// modes that are not strengths at all: Noir, the whole finished picture in
// black and white — a 1930s print, with a grain and a flicker of its own —
// and the letterbox bars it cuts the frame with (render/look.js carries
// them on their own noir uniform), the three suit grades beside them,
// each recolouring the finished picture to a suit's own light before
// Noir's tone is taken over it — the Venom charge, Spider-2099 and the
// Symbiote (finish.frag, on their own suit uniform) — and above them the
// city's own hour and weather: the Hour, the evening walking its round
// from dusk into night and back on the twilight the whole city reads
// (game/hour.js, play.js), and the Rain, the shower the game breathes
// onto its weather uniform — falling strokes in the finish pass, slick
// rippling streets in the roadGlaze (render/finish.frag, render/look.js,
// world/street/rain.js). A switch left on
// is the level preset's own strength, never
// more (a mode, which no preset holds, runs at its full strength at every
// level); off, the mark leaves the picture entirely. The state reaches the
// gains through look.stock() (render/look.js), so a Graphics change or a
// shed scale re-applies it, and with every switch on the game draws exactly
// as it did before this page existed.
import { head } from './ink.js'

// The key the settings are kept under.
const KEY = 'swing-print'

// The effects the page offers, in the order it lists them: the seven modes
// first (Noir and the letterbox, the three suit grades, then the city's
// hour and weather), the print's own gain table after (render/look.js),
// the page's three additions, then the two the level presets hold back.
export const EFFECTS = [
  {name:'noir', label:'Spider Noir', what:'the whole picture in black and white — a 1930s print, grain, flicker and all'},
  {name:'bars', label:'Letterbox', what:'the 2.39:1 frame a projector gate cuts, while Noir is on'},
  {name:'venom', label:'Venom charge', what:"Miles's mode — the dusk's blues lift toward the electric and his reds run hotter"},
  {name:'neon', label:'Spider-2099', what:"the future's grade — Nueva York's deep blue, a magenta heat on the highlights"},
  {name:'symbiote', label:'Symbiote', what:"the black suit's grade — the colour drains to its darkness and red alone keeps its voice"},
  {name:'hour', label:'The hour', what:'the evening on its round — the dusk deepens into night, holds, and the light comes back'},
  {name:'rain', label:'Rain', what:'a shower sweeps the city — drawn strokes in the lamp light, the streets slick and rippling'},
  {name:'ink', label:'Ink lines', what:'contours and creases'},
  {name:'plates', label:'Plate slip', what:'red and blue print layers apart'},
  {name:'ghost', label:'Ghost doubling', what:'doubled plates at speed and on a quick pan'},
  {name:'stroke', label:'Motion blur', what:'the wet strokes and smear the street takes at speed and on a quick pan'},
  {name:'echo', label:'Ink trails', what:'the red and blue impressions that trail the figure'},
  {name:'screen', label:'Screen dots', what:'halftone on half-lit surfaces'},
  {name:'hatch', label:'Hatching', what:'lines in shadow'},
  {name:'rim', label:'Sun rim', what:'the hot edge of a cast shadow'},
  {name:'glass', label:'Glassy panes', what:'sky mirrored in dark windows'},
  {name:'rooms', label:'Lamp colours', what:'varied lamps behind windows'},
  {name:'glow', label:'Lamp halos', what:'the screened halo of lamps and signs'},
  {name:'flourish', label:'Flourishes', what:'bursts, speed lines, impact panels'},
  {name:'grain', label:'Grain', what:'film grain over the picture'},
  {name:'vignette', label:'Vignette', what:'the dark corners of the picture'},
  {name:'air', label:'Figure ink', what:'the figure gathered into ink at speed and after dark'},
  {name:'group', label:'Tone groups', what:'warm light and violet shade — off at every level'},
  {name:'layers', label:'Layered air', what:'stepped haze between skylines — off at every level'}
]

// The modes: no preset holds them, so a switch turned on carries one at
// full strength at every level (render/look.js quality()); off is off.
const MODES = new Set(['noir','bars','venom','neon','symbiote','hour','rain'])

// The state as it starts: every mark of the print on, the two the level
// presets hold back (tone groups, layered air) and the seven modes off
// with them — with every switch at its start the game draws as it always
// did.
export const defaults = () => Object.fromEntries(EFFECTS.map(e =>
  [e.name, e.name !== 'group' && e.name !== 'layers' && !MODES.has(e.name)]))

// A kept state as the page reads it: the defaults, whatever a kept record
// holds over them (unknown names dropped, every value a plain true or
// false). Nothing kept, or a record unreadable, is the defaults. Pure.
export const readOf = value => {
  const state = defaults()
  if (!value) return state
  let kept = null
  try { kept = JSON.parse(value) } catch { kept = null }
  if (!kept || typeof kept !== 'object' || Array.isArray(kept)) return state
  for (const effect of EFFECTS)
    if (effect.name in kept) state[effect.name] = !!kept[effect.name]
  return state
}

// The settings themselves: read once, kept at once on every change. A
// storage that will not answer (a page without one) keeps the state for
// this page only, as sense.js does.
export function printSettings(storage = () => localStorage) {
  let state = null
  const kept = () => { try { return storage().getItem(KEY) } catch { return null } }
  state = readOf(kept())
  const keep = () => { try { storage().setItem(KEY, JSON.stringify(state)) } catch { /* this page only */ } }
  return {
    state: () => ({...state}),
    on: name => !!state[name],
    set(name, on) { if (name in state) { state[name] = !!on; keep() } },
    all() { for (const effect of EFFECTS) state[effect.name] = true; keep() },
    none() { for (const effect of EFFECTS) state[effect.name] = false; keep() }
  }
}

const escape = text => String(text).replace(/[&<>"]/g, c => '&#'+c.charCodeAt(0)+';')

// One effect's row: what it is, and its switch. The label carries the
// effect's own name and, smaller after it, what the mark does.
export const row = (effect, on) =>
  `<div class="row"><span id="print-${effect.name}-label">${escape(effect.label)}<i> — ${escape(effect.what)}</i></span>`+
  `<button type="button" class="flip" data-act="${effect.name}" aria-pressed="${on}" aria-labelledby="print-${effect.name}-label">${on ? 'On' : 'Off'}</button></div>`

// The page: the whole print's two moves first (every switch on, every
// switch off), then one row per effect, then the note — laid out in the
// Controls page's own section style (pages.css), so no style of its own.
export const page = (state, direct = false) =>
  head('print-title', 'Print', direct)+
  `<section class="camera" aria-labelledby="print-effects"><h3 id="print-effects">The effects</h3>`+
  `<div class="row"><button type="button" class="flip" data-act="all">All on</button>`+
  `<button type="button" class="flip" data-act="none">All off</button></div>`+
  EFFECTS.map(effect => row(effect, !!state[effect.name])).join('')+
  `<p class="note">Each switch is its mark at its own strength — never more. The Graphics setting still sheds the print on a slow machine, whatever is kept here.</p></section>`

// The page as the menu offers it (overlay.js): `print`, the settings above;
// `look`, the render's own way to the gains (ctx.look), told the state at
// once so a change lands in the same frame's picture.
export function printPanel({print, look = null} = {}) {
  const node = document.createElement('div')
  node.className = 'guide'
  node.setAttribute('role', 'group')
  node.setAttribute('aria-labelledby', 'print-title')
  let back = () => {}, close = () => {}, direct = false
  // Every change rides to the gains as it is kept, so the picture behind
  // the open card answers at once.
  const synced = () => { if (look?.stock) look.stock(print.state()) }
  function paint(refocus) {
    direct = !!node.querySelector('[data-act="close"]')
    node.innerHTML = page(print.state(), direct)
    if (refocus) node.querySelector('[data-act]')?.focus({preventScroll:true})
  }
  node.addEventListener('click', e => {
    const hit = e.target.closest('button')
    if (!hit) return
    const act = hit.dataset.act
    if (act === 'back') return back()
    if (act === 'close') return close()
    if (act === 'all') { print.all(); synced(); return paint(hit) }
    if (act === 'none') { print.none(); synced(); return paint(hit) }
    if (EFFECTS.some(effect => effect.name === act)) {
      const on = !print.on(act)
      print.set(act, on)
      synced()
      hit.setAttribute('aria-pressed', String(on))
      hit.textContent = on ? 'On' : 'Off'
    }
  })
  return {node, label: 'Print',
    open(panel, done, from = 'menu', shut = done) {
      back = done
      close = shut
      direct = from === 'play'
      node.innerHTML = page(print.state(), direct)
      panel.append(node)
    }}
}
