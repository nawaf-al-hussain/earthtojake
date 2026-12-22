// The capture build's ?rehearse=glide hook: the director borrows the
// motor's gliding flag (and a full tank) so the wing's poses can be
// photographed without flying for it. Runs with the capture globals set
// before the player modules load, in a process of its own.
globalThis.__CAPTURE__=true
globalThis.location={search:'?rehearse=glide'}

import test from 'node:test'
import assert from 'node:assert/strict'
// Dynamic import: the capture globals must exist before the player
// modules read them, and static imports would hoist past the shim.
const {director}=await import('../src/player/phases.js')

const air=extra=>({mode:'air',age:0,velocity:{x:0,y:-9,z:14},dive:false,touchdown:Infinity,
  clearance:150,anchor:null,hoist:null,move:null,moveAge:0,...extra})

test('?rehearse=glide stages the wing on any free-flight action',()=>{
  const direct=director()
  let action=air()
  const view=direct(action,1/60,false)
  assert.equal(view.move,'glide','the glide move staged')
  assert.equal(view.gliding,true,'the wing flag borrowed')
  assert.equal(view.glide,1,'a full tank for the photograph')
  assert.equal(view.mode,'air','the mode stays air')
  // A line or the ground never stages it.
  const grounded=direct(air({mode:'ground'}),1/60,false)
  assert.notEqual(grounded.move,'glide')
  const held=direct(air({anchor:{x:0,y:40,z:0},mode:'swing',hand:1}),1/60,false)
  assert.notEqual(held.move,'glide')
})
