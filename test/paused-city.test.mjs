// The HUD stays as it is in play through a pause: the menu's dialog keeps
// the top-right row whole (the count of players, the course list, Discord
// and Pause), the radio and "Made with RenderBoy" above its backdrop while
// open (keep.js), each where it was.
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

test('keep: a button marked data-nopad stays out of the gamepad\'s way round the card',()=>{
  const p = page(), kept = keeper(p.dialog,p.body)
  const button = (name, nopad) => ({name, closest:query => query === '[data-nopad]' && nopad ? {} : null})
  const count = button('count'), pause = button('pause',true)
  const row = node('row',[count,pause])
  p.body.append(row)
  kept.keep(row)
  p.dialog.open = true
  kept.place()
  assert.deepEqual(kept.buttons(),[count])
})

test('paused, the HUD steps back: the menu has a way to all it offered',()=>{
  const main = read('src/main.js'), overlay = read('src/game/input/overlay.js')
  const controls = read('src/game/input/controls.css')
  // The row stays home, out of the dialog, and is not kept over the card;
  // nor is the credit. The radio's tuner is the one piece the dialog holds.
  assert.doesNotMatch(overlay,/keep\(corner/)
  assert.doesNotMatch(main,/keep\(madeWith/)
  assert.match(main,/keep:\(node,back\)=>ui\.menu\.keep\(node,back\)/)
  // The corner is no longer part of the play, which hides while paused.
  assert(overlay.indexOf('<div class="corner"') > overlay.indexOf('<output></output>'))
  assert.match(overlay,/corner\.hidden = state\.hide\n/)
  // Both pills are asked each frame, before a paused frame returns.
  const paint = main.indexOf('if((state.paused||!elapsed)&&!refresh&&!resize)return')
  for (const call of ['playing.show(!ui.hide)','course.show(!ui.hide)']) {
    assert(main.includes(call),call)
    assert(main.indexOf(call) < paint,call)
  }
  // Paused, the map, the clock, the row, the radio (but an open tuner) and
  // the credit step back, and the frame dims under the card.
  assert.match(controls,/^body:has\(\.ink-controls dialog\[open\]\) :is\(\.ink-route,\.ink-controls \.corner,\.ink-live,\.ink-city,#made-with,\.ink-radio:not\(\.open\)\) \{display:none!important\}$/m)
  assert.match(controls,/\.ink-controls dialog::backdrop \{background:none\}/)
  assert.match(controls,/body:has\(\.ink-controls dialog\[open\]\)::after \{[^}]*position:fixed;[^}]*z-index:0;[^}]*pointer-events:none;/)
  assert.match(controls,/^\.ink-controls dialog>article \{z-index:5\}$/m)
  assert.doesNotMatch(controls,/--above|--below|--lid/)
})

test('on a screen held sideways the whole pause card fits: the stub beside the page, a lower page when short',()=>{
  const css = read('src/game/input/controls.css'), race = read('src/game/routes/race.css')
  const at = css.indexOf('@media (min-width:520px) and (min-aspect-ratio:1/1) {')
  assert(at > 0)
  const wide = css.slice(at, css.indexOf('\n}\n', at))
  assert(wide.includes('.ink-controls dialog:has(>article:first-child:not([hidden])) {width:min(780px,calc(100% - var(--left) - var(--right) - 20px))}'))
  const short = css.slice(css.indexOf('@media (max-height:575px) {\n  .ink-controls dialog>article:first-child>.page'))
  const block = short.slice(0, short.indexOf('\n}\n'))
  for (const rule of ['.ink-controls dialog>article:first-child h2 {font-size:32px}','.ink-controls .actions button {height:52px;'])
    assert(block.includes(rule),rule)
  // No keys' strip under the card: the Controls page has them.
  assert.doesNotMatch(css,/dialog \.cue/)
  // The results' buttons stay pinned at the card's foot on every screen.
  assert.match(race,/^\.ink-controls \.race \.results footer \{position:sticky;bottom:0;z-index:1;background:var\(--sheet\);box-shadow:0 0 0 8px var\(--sheet\)\}$/m)
})
