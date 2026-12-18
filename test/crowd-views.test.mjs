// How the others are seen (src/crowd/views.js): the two flips, kept from
// visit to visit in the page's own store, and nothing but the two.
import test from 'node:test'
import assert from 'node:assert/strict'

// The store, as a page has it, empty until kept.
let kept=null,put=null
globalThis.localStorage={
  getItem(){return kept},
  setItem(k,v){kept=v;put=v}
}

const {views,load,save}=await import('../src/crowd/views.js')

test('the defaults bring back the fork: solid, and no one thinning up close',()=>{
  load()
  assert.equal(views.solid,true)
  assert.equal(views.ghost,false)
})

test('a flip kept is a flip found again, and the store holds nothing but the two',()=>{
  views.solid=false;views.ghost=true
  save()
  assert.deepEqual(JSON.parse(kept),{solid:false,ghost:true})
  // Found again from the store.
  views.solid=true;views.ghost=false
  load()
  assert.equal(views.solid,false)
  assert.equal(views.ghost,true)
})

test('a store that says nothing of a flip leaves it as it stands',()=>{
  kept=JSON.stringify({solid:true})
  views.solid=false;views.ghost=false
  load()
  assert.equal(views.solid,true)
  assert.equal(views.ghost,false)
})

test('a store that is not the views' ,()=>{
  for(const junk of ['not json at all','null','42','{"solid":"yes"}','{"ghost":1}','[]']){
    kept=junk
    views.solid=false;views.ghost=true
    load()
    assert.equal(views.solid,false,'kept for '+junk)
    assert.equal(views.ghost,true,'kept for '+junk)
  }
})

test('a page that never kept anything begins at the defaults',async()=>{
  // A fresh copy of the module, as a new page's would be: nothing kept
  // yet, so the fork's way stands.
  kept=null
  const fresh=await import('../src/crowd/views.js?fresh')
  assert.equal(fresh.views.solid,true)
  assert.equal(fresh.views.ghost,false)
  // And keeping with a store that refuses (private modes, a full disk) is
  // not an error: the page keeps the flips for itself alone.
  fresh.views.solid=false;fresh.views.ghost=true
  kept='untouched'
  globalThis.localStorage.setItem=()=>{throw new Error('full')}
  fresh.save()
  assert.equal(kept,'untouched')
  globalThis.localStorage.setItem=(k,v)=>{kept=v}
  fresh.save()
  assert.deepEqual(JSON.parse(kept),{solid:false,ghost:true})
})
