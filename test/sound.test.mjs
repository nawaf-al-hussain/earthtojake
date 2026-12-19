// One Sound switch: the effects and the radio on and off together, kept in
// one setting, and a browser that muted either of the two old switches
// starts muted. The radio's switch (M) turns the radio alone off and on.
import test from 'node:test'
import assert from 'node:assert/strict'

function storage(entries={}) {
  const map = new Map(Object.entries(entries))
  return {getItem:k=>map.has(k)?map.get(k):null, setItem:(k,v)=>map.set(k,String(v)), removeItem:k=>map.delete(k), map}
}

async function sound(entries) {
  const before = {localStorage:globalThis.localStorage, document:globalThis.document}
  const store = storage(entries)
  globalThis.localStorage = store
  globalThis.document = {hidden:false, addEventListener(){}}
  try {
    const {createSound} = await import('../src/sound.js')
    return {sound:createSound(), store, restore:()=>Object.assign(globalThis,before)}
  } catch (e) { Object.assign(globalThis,before); throw e }
}

test('sound starts on, and one switch turns it off and on, kept in one setting',async()=>{
  const {sound:s, store, restore} = await sound()
  try {
    assert.equal(s.on,true)
    s.toggle()
    assert.equal(s.on,false)
    assert.deepEqual([...store.map],[['swing-sound','off']])
    s.toggle()
    assert.equal(s.on,true)
    assert.equal(store.map.size,0)
  } finally { restore() }
})

test('a browser that muted the sound or the music starts muted',async()=>{
  for (const entries of [{'swing-sound':'off'},{'swing-music':'off'},{'swing-sound':'off','swing-music':'off'}]) {
    const {sound:s, store, restore} = await sound(entries)
    try {
      assert.equal(s.on,false,JSON.stringify(entries))
      // Turned on again, the old music setting goes with it.
      s.toggle()
      assert.equal(s.on,true)
      assert.equal(store.map.size,0)
    } finally { restore() }
  }
})

test('M and the radio switch turn off the radio alone, and the browser keeps it',async()=>{
  const {sound:s, store, restore} = await sound()
  try {
    assert.equal(s.music,true)
    s.toggleMusic()
    assert.deepEqual([s.on,s.music],[true,false])
    assert.deepEqual([...store.map],[['swing-tune','off']])
    // The Sound switch leaves the radio off.
    s.toggle()
    s.toggle()
    assert.deepEqual([s.on,s.music],[true,false])
    s.toggleMusic()
    assert.deepEqual([s.on,s.music],[true,true])
    assert.equal(store.map.size,0)
  } finally { restore() }
})

test('a browser starts with the radio as it was left, and asking for it turns the sound on',async()=>{
  const {sound:s, store, restore} = await sound({'swing-tune':'off'})
  try {
    assert.deepEqual([s.on,s.music],[true,false])
    s.toggle()
    assert.deepEqual([s.on,s.music],[false,false])
    s.toggleMusic()
    assert.deepEqual([s.on,s.music],[true,true])
    assert.equal(store.map.size,0)
  } finally { restore() }
})
