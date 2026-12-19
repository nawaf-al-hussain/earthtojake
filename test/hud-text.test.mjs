import test from 'node:test'
import assert from 'node:assert/strict'
import {text,mode,modeWords} from '../src/game/routes/hud.js'

// A label with the few parts of an element that text() touches.
function label(words) {
  const node={kids:[],writes:0,swaps:0,
    get firstChild() { return node.kids[0]??null },
    get textContent() { return node.kids.map(k=>k.data).join('') },
    set textContent(value) {
      node.swaps++
      node.kids=value ? [{nodeType:3,data:value,get nextSibling() { return node.kids[1]??null }}] : []
    }}
  if (words) node.textContent=words, node.swaps=0
  return node
}

// The clock and the distance change every frame: their words change in the
// same text node, with nothing put into or taken out of the page.
test('a label keeps its text node as its words change', () => {
  const clock=label('0:01.20'), words=clock.firstChild
  for (const value of ['0:01.21','0:01.22','↓ 120 m']) {
    text(clock,value)
    assert.equal(clock.textContent,value)
    assert.equal(clock.firstChild,words)
  }
  assert.equal(clock.swaps,0)
})

test('a label still empties, fills, and leaves the same words alone', () => {
  const note=label('')
  text(note,'Free roam')
  assert.equal(note.textContent,'Free roam')
  assert.equal(note.swaps,1)
  text(note,'Free roam')
  assert.equal(note.swaps,1)
  text(note,'')
  assert.equal(note.textContent,'')
  assert.equal(note.firstChild,null)
  // More than one node inside: replaced whole, as before.
  const mixed=label('a')
  mixed.kids.push({nodeType:1,data:'b'})
  text(mixed,'c')
  assert.equal(mixed.textContent,'c')
  assert.equal(mixed.kids.length,1)
})

// Where the clock sits in a run, out of one the HUD says which way the game
// is played: free roam, or the start with the clock waiting.
test('the corner shows the clock in a run and the mode out of one', () => {
  for (const state of ['run','done','left']) assert.equal(mode({state}),'clock',state)
  assert.equal(mode({state:'ready'}),'ready')
  assert.equal(mode({state:'idle'}),'roam')
  assert.equal(mode({state:'idle',roaming:true}),'roam')
  assert.equal(modeWords('roam'),'Free roam')
  assert.equal(modeWords('ready'),'Ready')
  assert.equal(modeWords('clock'),'')
})
