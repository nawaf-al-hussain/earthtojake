// What the Multiplayer panel shows (src/crowd/card.js), from plain facts.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {card} from '../src/crowd/card.js'

const cities=[{name:'manhattan',label:'Manhattan'},{name:'sunset',label:'Sunset City'}]
const facts=(more={})=>({on:true,from:'play',live:1234,answer:{cap:60,at:0,cities:{manhattan:[60,35,12],sunset:[4]}},
  here:{city:'manhattan',index:1,people:36,names:['Zed','Amy'],me:'Rook'},city:'manhattan',cities,cap:60,joining:null,
  say:'',share:true,...more})
const text=html=>html.replace(/<svg[\s\S]*?<\/svg>/g,'').replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim()

test('online now: everyone playing, and those in multiplayer in each city',()=>{
  const said=text(card(facts()))
  assert.match(said,/Online now 1,234 playing/)
  assert.match(said,/In multiplayer: Manhattan 107 · Sunset City 4/)
  // Without the count of everyone, those in multiplayer.
  assert.match(text(card(facts({live:null}))),/Online now 111 playing/)
  assert.match(text(card(facts({live:null,answer:null}))),/Online now … /)
})

test('your room: the city, its number, its count, and only the names it has shown',()=>{
  const said=text(card(facts()))
  assert.match(said,/Your room Manhattan · Room 2 36 players Rook you Amy Zed \+ 33 players with no name shown/)
  // This player's own name only once the room shows it.
  const unnamed=card(facts({here:{city:'manhattan',index:1,people:1,names:[],me:null}}))
  assert.match(text(unnamed),/Room 2 1 player 1 player with no name shown/)
  assert(!unnamed.includes('class="names"'))
  // Names are the room's, written as text.
  const odd=card(facts({here:{city:'manhattan',index:0,people:2,names:['<b>x</b>'],me:null}}))
  assert(odd.includes('&#60;b&#62;x&#60;/b&#62;'))
  assert.match(text(card(facts({here:null}))),/Your room Joining…/)
  assert.match(text(card(facts({here:null,joining:2}))),/Your room Joining room 3…/)
})

test('rooms: each with its count, a Join where there is space, and none where full or here',()=>{
  const html=card(facts())
  assert.match(text(html),/Rooms in Manhattan Room 1 60 \/60 Full Room 2 36 \/60 You’re here Room 3 12 \/60 Join/)
  const joins=[...html.matchAll(/data-act="join" data-room="(\d)"/g)].map(m=>Number(m[1]))
  assert.deepEqual(joins,[2])
  // A room being joined says so in place of its button.
  const joining=card(facts({joining:2}))
  assert(!joining.includes('data-act="join"'))
  assert.match(text(joining),/Room 3 12 \/60 Joining…/)
  // No full button is a button: the gamepad's way round skips it.
  assert(!/<button[^>]*disabled/.test(html))
})

test('invite: shared where the page can, else copied, and only from a room',()=>{
  assert.match(text(card(facts())),/Invite a friend/)
  assert.match(text(card(facts({share:false}))),/Copy invite link/)
  assert(!card(facts({here:null})).includes('data-act="invite"'))
})

test('the others: two flips, at the state the views stand at, and gone when no views are given',()=>{
  const html=card(facts({views:{solid:true,ghost:false}}))
  assert.match(text(html),/The others Bump into others You and they hold their ground — no walking through On Fade up close They thin away as you step to them \(the room’s way\) Off/)
  const acts=[...html.matchAll(/data-act="(solid|ghost)" aria-pressed="(true|false)"/g)].map(m=>[m[1],m[2]])
  assert.deepEqual(acts,[['solid','true'],['ghost','false']])
  // The other way round says so.
  const flipped=card(facts({views:{solid:false,ghost:true}}))
  assert(flipped.includes('data-act="solid" aria-pressed="false"'))
  assert(flipped.includes('data-act="ghost" aria-pressed="true"'))
  // Off reads as Off.
  assert.match(text(flipped),/Bump into others You and they hold their ground — no walking through Off/)
  // Without views — an older caller of the card — the section changes nothing.
  const old=card(facts())
  assert(!old.includes('class="others"'))
  assert(!old.includes('data-act="solid"'))
})

test('single player: a plain button at the foot, and in single player the panel offers multiplayer alone',()=>{
  const on=card(facts())
  assert.match(on,/<button type="button" class="solo" data-act="solo">Single player<\/button>$/)
  // The solo button is a plain button, not a flip of its own.
  assert(!/class="solo"[^>]*aria-pressed/.test(on))
  const off=card(facts({on:false}))
  assert.match(text(off),/You’re playing single player: no one else is shown in the city, and no one sees you\./)
  assert.match(off,/class="go" data-act="multi">Play multiplayer</)
  assert(!off.includes('data-act="solo"'))
  for(const act of ['join','invite'])assert(!off.includes('data-act="'+act+'"'),act)
  assert(!off.includes('Online now'))
  // A game with no crowd now says so, and fetches nothing more of rooms.
  const resting=card(facts({answer:'off',here:null}))
  assert.match(text(resting),/Multiplayer is resting for now/)
  assert.match(resting,/data-act="solo">Single player</)
  assert(!resting.includes('data-act="join"'))
})

test('an X over the game, Back over the menu',()=>{
  assert.match(card(facts()),/class="close" data-act="close" aria-label="Close"/)
  assert.match(text(card(facts({from:'menu'}))),/Multiplayer Back/)
  assert.match(text(card(facts({say:'Room 1 is full'}))),/Room 1 is full/)
})

test('the count opens the panel, in the pause dialog\'s own place for it',()=>{
  const main=readFileSync(new URL('../src/main.js',import.meta.url),'utf8')
  const overlay=readFileSync(new URL('../src/game/input/overlay.js',import.meta.url),'utf8')
  assert.match(main,/ui\.menu\.offer\(crowdPanel,'crowd'\)/)
  assert.match(main,/ui\.menu\.openPanel\('play','crowd'\)/)
  // Opened over the game, its close resumes play, and Escape and B do too.
  assert.match(overlay,/from === 'play' \? \(\) => invoke\('togglePause'\) : back/)
  assert.match(overlay,/if \(origin === 'play'\) return false/)
})
