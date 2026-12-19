// The HUD stays as it is in play through a pause: the menu's dialog keeps
// the city's name, the count of players, the corner's buttons and "Made with
// RenderBoy" above its backdrop while open (keep.js), each where it was.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { keeper } from '../src/game/input/keep.js'

const read = path => readFileSync(new URL('../'+path,import.meta.url),'utf8')

// Just enough of a page: nodes that hold one another, and a dialog that opens.
function node(name, buttons = []) {
  const n = {name, parentNode:null, children:[], buttons,
    append(child) {
      if (child.parentNode) child.parentNode.children.splice(child.parentNode.children.indexOf(child),1)
      child.parentNode = n
      n.children.push(child)
      n.moves = (n.moves||0)+1
    },
    contains(other) { for (let at = other; at; at = at.parentNode) if (at === n) return true; return false },
    querySelectorAll(query) { assert.equal(query,'button'); return n.buttons }}
  return n
}
function page() {
  const body = node('body'), dialog = node('dialog'), chip = node('chip',['toggle','manhattan','sunset'])
  dialog.open = false
  body.append(chip)
  let listOpen = false, closed = 0
  const back = () => { if (!listOpen) return false; listOpen = false; closed++; return true }
  return {body, dialog, chip, back, open(){ listOpen = true }, get listOpen(){ return listOpen }, get closed(){ return closed }}
}

test('keep: the piece is in the dialog while it is open, and back in the page after',()=>{
  const p = page(), kept = keeper(p.dialog,p.body)
  kept.keep(p.chip,p.back)
  assert.equal(p.chip.parentNode,p.body,'Shut: it stays in the page')
  p.dialog.open = true
  kept.place()
  assert.equal(p.chip.parentNode,p.dialog,'Open: in the dialog, above its backdrop')
  assert.equal(p.dialog.children.at(-1),p.chip,'After the card in the focus order')
  // Placing again moves nothing.
  const moves = p.dialog.moves
  kept.place()
  assert.equal(p.dialog.moves,moves)
  p.dialog.open = false
  kept.place()
  assert.equal(p.chip.parentNode,p.body)
  assert(!p.dialog.contains(p.chip))
})

test('keep: a move closes its list; Escape and B close the list before they resume',()=>{
  const p = page(), kept = keeper(p.dialog,p.body)
  kept.keep(p.chip,p.back)
  // A list open in play closes as the menu opens.
  p.open()
  p.dialog.open = true
  kept.place()
  assert.equal(p.listOpen,false)
  // In the menu: back() closes an open list and says so; with none open it lets the menu go on.
  p.open()
  assert.equal(kept.back(),true)
  assert.equal(p.listOpen,false)
  assert.equal(kept.back(),false)
  // A shut dialog has nothing to go back from.
  p.open()
  p.dialog.open = false
  assert.equal(kept.back(),false)
  assert.equal(p.listOpen,true)
})

test('keep: its buttons join the gamepad\'s way round the card only while in the dialog',()=>{
  const p = page(), kept = keeper(p.dialog,p.body)
  assert.deepEqual(kept.buttons(),[],'Nothing kept')
  kept.keep(p.chip,p.back)
  assert.deepEqual(kept.buttons(),[])
  p.dialog.open = true
  kept.place()
  assert.deepEqual(kept.buttons(),['toggle','manhattan','sunset'])
  kept.keep(null)
  assert.deepEqual(kept.buttons(),[])
})

test('keep: a piece that is itself a button joins the gamepad\'s way as one',()=>{
  const p = page(), kept = keeper(p.dialog,p.body)
  const count = node('count')
  count.matches = query => query === 'button'
  p.body.append(count)
  kept.keep(count)
  p.dialog.open = true
  kept.place()
  assert.deepEqual(kept.buttons(),[count])
})

test('keep: each piece goes back to its own home, and only those marked for it join the gamepad\'s way',()=>{
  const p = page(), kept = keeper(p.dialog,p.body)
  const controls = node('controls'), corner = node('corner',['pause']), count = node('count',['count'])
  controls.append(corner)
  p.body.append(count)
  kept.keep(p.chip,p.back)
  kept.keep(corner,undefined,{home:controls,pad:false})
  kept.keep(count,undefined,{pad:false})
  p.dialog.open = true
  kept.place()
  for (const piece of [p.chip,corner,count]) assert.equal(piece.parentNode,p.dialog)
  // The corner's own buttons are reached as the game's are, not from the card.
  assert.deepEqual(kept.buttons(),['toggle','manhattan','sunset'])
  // B closes the city's list alone; nothing else is open to close.
  p.open()
  assert.equal(kept.back(),true)
  assert.equal(kept.back(),false)
  p.dialog.open = false
  kept.place()
  assert.equal(p.chip.parentNode,p.body)
  assert.equal(corner.parentNode,controls)
  assert.equal(count.parentNode,p.body)
  // Kept again, a piece is held once.
  kept.keep(corner,undefined,{home:controls,pad:false})
  p.dialog.open = true
  kept.place()
  assert.equal(p.dialog.children.filter(child=>child===corner).length,1)
})

test('paused, the HUD is the one in play: kept, shown and undimmed',()=>{
  const main = read('src/main.js'), overlay = read('src/game/input/overlay.js')
  const controls = read('src/game/input/controls.css'), hud = read('src/game/routes/hud.js'), screen = read('src/screen.css')
  // The count, the city and the credit, kept with their own homes; the
  // credit out of the card's gamepad way, the count in it, for it opens
  // the Multiplayer panel.
  assert.match(main,/ui\.menu\.keep\(playing\.node\)/)
  assert.match(main,/ui\.menu\.keep\(madeWith,undefined,\{pad:false\}\)/)
  assert.match(overlay,/keep\(corner, undefined, \{home:root, pad:false\}\)/)
  // The corner is no longer part of the play, which hides while paused.
  assert(overlay.indexOf('<div class="corner">') > overlay.indexOf('<output></output>'))
  assert.match(overlay,/corner\.hidden = state\.hide\n/)
  // Both pills are asked each frame, paused or not, before a paused frame returns.
  const paint = main.indexOf('if((state.paused||!elapsed)&&!refresh&&!resize)return')
  for (const call of ['playing.show(!ui.hide)','switcher.show(!ui.hide)']) {
    assert(main.includes(call),call)
    assert(main.indexOf(call) < paint,call)
  }
  assert(!main.includes('playing.show(!state.paused'))
  // The dim is under the HUD, not over it, and the HUD does not hide for the card.
  assert.match(controls,/\.ink-controls dialog::backdrop \{background:none\}/)
  assert.match(controls,/body:has\(\.ink-controls dialog\[open\]\)::after \{[^}]*position:fixed;[^}]*z-index:0;[^}]*pointer-events:none;/)
  // Only the first-visit line, the pointer into the scene and the word for
  // free roam, where the card stands, give way to the card.
  assert.match(hud,/dialog\[open\]\) \.ink-route :is\(\.hint,\.tip,\.mode\) \{visibility:hidden\}/)
  // On a desktop the card keeps clear of the row at the top and the credit at
  // the foot; on a touch screen it stands in the middle, over the HUD.
  assert.match(controls,/body:not\(:has\(>#open-full\)\) \.ink-controls:not\(\.touch\) dialog \{--above:60px;--below:50px\}/)
  for (const rule of controls.match(/[^{}\n]*\{--above:[^}]*\}/g)) assert.match(rule,/\.ink-controls:not\(\.touch\) dialog/,rule)
  assert.match(controls,/^\.ink-controls\.touch dialog>article \{z-index:5\}$/m)
  assert.match(controls,/^body:has\(\.ink-controls\.touch\) \.ink-city\.open \{z-index:6\}$/m)
  assert.doesNotMatch(screen,/dialog\[open\]\) #made-with/)
})

test('paused, the Pause button shows the play mark and is named Resume',()=>{
  const overlay = read('src/game/input/overlay.js'), ink = read('src/game/input/ink.js')
  assert.match(ink,/^  play: '/m)
  assert.match(overlay,/aria-label="Pause" title="Pause \(Esc\)"[^>]*>\$\{ring\}\$\{icon\('pause'\)\}<\/button>/)
  assert.match(overlay,/pause\.setAttribute\('aria-label', lastPaused \? 'Resume' : 'Pause'\)/)
  assert.match(overlay,/pause\.title = lastPaused \? 'Resume \(Esc\)' : 'Pause \(Esc\)'/)
  assert.match(overlay,/outerHTML = icon\(lastPaused \? 'play' : 'pause'\)/)
  // Painted on each update, as the dialog opens and closes.
  const update = overlay.slice(overlay.indexOf('function update()'))
  assert(update.indexOf('paintPause()') > update.indexOf('menu.showModal()'))
})

test('on a desktop of laptop height the whole pause card fits, clear of the keys\' strip',()=>{
  const css = read('src/game/input/controls.css'), race = read('src/game/routes/race.css')
  // The strip's own room at the foot while the pause card is up.
  assert.match(css,/@media \(min-height:576px\) \{\s*body:not\(:has\(>#open-full\)\) \.ink-controls:not\(\.touch\) dialog:has\(>article:first-child:not\(\[hidden\]\)\) \{--below:calc\(clamp\(14px,4vh,42px\) \+ 50px\)\}/)
  // The strip sits clamp(14px,4vh,42px) up and is under 50px tall.
  assert.match(css,/\.ink-controls \.cue,\.ink-controls output \{[^}]*bottom:calc\(var\(--bottom\) \+ clamp\(14px,4vh,42px\)\)/)
  const at = css.indexOf('@media (min-height:576px) and (max-height:920px) and (min-width:960px) {')
  assert(at > 0)
  const block = css.slice(at, css.indexOf('\n}\n', at))
  const A = '.ink-controls:not(.touch) dialog>article:first-child'
  assert(block.includes('.ink-controls:not(.touch) dialog:has(>article:first-child:not([hidden])) {width:560px}'))
  for (const rule of [' .actions[data-n="4"] {flex-wrap:nowrap}',' .settings[data-n] {--cols:var(--n)}',
    ' .credit {margin-top:8px;padding-top:2px;grid-template-columns:repeat(4,minmax(0,1fr))}',
    ' .news .signup :is(.join,.done) {grid-column:2;grid-row:1/span 2}'])
    assert(block.includes(A+rule),rule)
  // It keeps to the right: no margin of its own.
  assert(!/margin:auto[;}]/.test(block))
  // The results' buttons stay pinned at the card's foot on every screen.
  assert.match(race,/^\.ink-controls \.race \.results footer \{position:sticky;bottom:0;z-index:1;background:var\(--sheet\);box-shadow:0 0 0 8px var\(--sheet\)\}$/m)
})
