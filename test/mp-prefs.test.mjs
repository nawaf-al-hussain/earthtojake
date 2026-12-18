// The fork's own switches (crowd/prefs.js): kept in the browser, one
// instance for the page, on and off from the Multiplayer panel, and the
// panel's card showing each of them.
import test from 'node:test'
import assert from 'node:assert/strict'
import {prefs,MP_DEFAULTS,MP_LABELS} from '../src/crowd/prefs.js'
import {card} from '../src/crowd/card.js'

const store=()=>{
  const kept=new Map()
  return {
    getItem:k=>kept.has(k)?kept.get(k):null,
    setItem:(k,v)=>kept.set(k,String(v)),
    removeItem:k=>kept.delete(k)
  }
}

test('the switches stand as the fork played, until one is turned', () => {
  const kept=store(),set=prefs(kept)
  assert.deepEqual(set.all(),MP_DEFAULTS)
  assert.equal(set.near,true);assert.equal(set.solid,true);assert.equal(set.webs,true)
  // Nothing kept before anything is turned.
  assert.equal(kept.getItem('swing-mp-prefs'),null)
})

test('a switch turned is kept, and told to whoever watches', () => {
  const kept=store(),set=prefs(kept)
  const heard=[]
  const stop=set.on((name,on)=>heard.push([name,on]))
  set.set('near',false)
  assert.equal(set.near,false)
  assert.deepEqual(JSON.parse(kept.getItem('swing-mp-prefs')),{near:false,solid:true,webs:true})
  assert.deepEqual(heard,[['near',false]])
  // Turning it the way it stands says nothing.
  set.set('near',false)
  assert.deepEqual(heard,[['near',false]])
  stop()
  set.set('near',true)
  assert.deepEqual(heard,[['near',false]])
})

test('what was kept is what is read back, and nonsense is not', () => {
  const kept=store()
  kept.setItem('swing-mp-prefs',JSON.stringify({near:false,solid:'yes',webs:false,extra:1}))
  const set=prefs(kept)
  assert.deepEqual(set.all(),{near:false,solid:true,webs:false})
  // Unreadable, or nothing: the defaults stand.
  kept.setItem('swing-mp-prefs','{gone')
  assert.deepEqual(prefs(store()).all(),MP_DEFAULTS)
  assert.deepEqual(prefs(store()).all(),MP_DEFAULTS)
})

test('the card of the panel shows each switch, on and off, and the name it goes by', () => {
  const f={on:true,from:'menu',live:3,answer:{cap:60,cities:{manhattan:[3]}},here:null,
    city:'manhattan',cities:[{name:'manhattan',label:'Manhattan'}],prefs:{near:true,solid:false,webs:true}}
  const html=card(f)
  for(const k of Object.keys(MP_DEFAULTS)){
    assert.ok(html.includes('data-pref="'+k+'"'),'the '+k+' switch is there')
    assert.ok(html.includes(MP_LABELS[k].label),'the '+k+' name is there')
  }
  assert.ok(html.includes('aria-pressed="true"'),'the on ones say so')
  assert.ok(html.includes('aria-pressed="false"'),'the off ones say so')
  assert.ok(html.includes('>On</span>'),'>On</span>')
  assert.ok(html.includes('>Off</span>'),'>Off</span>')
  // None given, none shown — as the single-player card has no room to show.
  assert.ok(!card({...f,prefs:undefined}).includes('data-pref='))
})
