// What the Multiplayer panel shows (panel.js), as markup from plain facts,
// so it can be read and tested without a page. Top to bottom: how many are
// online, the room this player is in and the names in it, the city's rooms
// with a way into each that has space, an invite to this room, the fork's
// own settings for how the others show and play, and Single player. In
// single player it says so, with Play multiplayer.
import {roomsOf,totals} from './rooms.js'
import {MP_LABELS} from './prefs.js'

const glyph = path=>'<svg aria-hidden="true" viewBox="0 0 24 24">'+path+'</svg>'
export const marks = {
  close:glyph('<path d="m4.8 3.2 7.4 7.1 7-7.4 2 2.1-6.9 7.4 7 7-2.4 2.3-6.8-7.2-7.2 7.3-2-2.3 6.9-7-7.3-7z"/>'),
  back:glyph('<path d="M10.4 4.3 12.6 6 8.3 10.6l12.6-.5.1 3.4-12.8.3 4.6 4.3-2 2.1L2.7 12z"/>'),
  share:glyph('<path d="M17.6 2.4a3.6 3.6 0 1 1-2.8 5.9l-5.6 3a3.6 3.6 0 0 1 0 1.5l5.7 3a3.6 3.6 0 1 1-.9 1.9l-5.6-3a3.6 3.6 0 1 1 0-5.3l5.5-3a3.6 3.6 0 0 1 3.7-4Z"/>'),
  join:glyph('<path d="M3 10.6 14.6 10l-4.2-4.3 2.2-2.2 8.3 8.6-8.4 8.4-2.1-2.3 4.3-4.1L3 14Z"/>')
}

const escape = text=>String(text).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';')
const count = n=>Number(n).toLocaleString('en')
const players = n=>count(n)+(n === 1 ? ' player' : ' players')

// The facts: `on`, whether the player is in multiplayer; `from`, 'play' when the panel
// was opened over the game (an X closes it) else Back; `live`, everyone
// playing now (live.js), or null; `answer`, the rooms' counts
// (/crowd/rooms), 'off' when the game has no crowd now, or null while
// there is none; `here`, the room this page is in ({city, index, people,
// names, me}), or null; `city`, this page's city, and `cities`, [{name,
// label}]; `cap`, the most in a room; `joining`, the room asked for and
// not yet in; `say`, a line for the player; `share`, whether the page can
// share a link (else it copies one); `prefs`, the fork's own switches
// ({near, solid, webs}, crowd/prefs.js), or none to show none.
export function card(f) {
  const label = name=>f.cities.find(c=>c.name === name)?.label ?? name
  const head = '<header><h2 id="crowd-title">Multiplayer</h2>'+(f.from === 'play'
    ? '<button type="button" class="close" data-act="close" aria-label="Close">'+marks.close+'</button>'
    : '<button type="button" class="back" data-act="close">'+marks.back+'<span>Back</span></button>')+'</header>'
  const say = '<p class="say" role="status">'+escape(f.say || '')+'</p>'
  const solo = '<button type="button" class="solo" data-act="solo">Single player</button>'
  if (!f.on) return head+'<section class="off"><p>You’re playing single player: no one else is shown in the city, '+
    'and no one sees you.</p><button type="button" class="go" data-act="multi">Play multiplayer</button></section>'+say
  if (f.answer === 'off') return head+online(f,null,label)+
    '<section><p>Multiplayer is resting for now. Try again in a while.</p></section>'+say+solo
  return head+online(f,f.answer,label)+room(f,label)+list(f,label)+invite(f)+settings(f)+say+solo
}

function online(f,answer,label) {
  const sum = answer ? totals(answer) : null
  const parts = sum ? f.cities.map(c=>label(c.name)+' '+count(sum.cities[c.name] ?? 0)).join(' · ') : ''
  const big = Number.isSafeInteger(f.live) ? f.live : sum?.total ?? null
  return '<section class="online"><h3>Online now</h3>'+
    '<p class="big">'+(big === null ? '…' : '<b>'+count(big)+'</b> playing')+'</p>'+
    (parts ? '<p class="cities">In multiplayer: '+escape(parts)+'</p>' : '')+'</section>'
}

function room(f,label) {
  const here = f.here
  if (!here) return '<section class="room"><h3>Your room</h3><p>'+(f.joining !== null && f.joining !== undefined
    ? 'Joining room '+(f.joining+1)+'…' : 'Joining…')+'</p></section>'
  const names = [...(here.me ? ['<li class="me">'+escape(here.me)+' <i>you</i></li>'] : []),
    ...here.names.slice().sort((a,b)=>a.localeCompare(b)).map(n=>'<li>'+escape(n)+'</li>')]
  const unnamed = here.people-names.length
  return '<section class="room"><h3>Your room</h3>'+
    '<p class="where"><b>'+escape(label(here.city))+' · Room '+(here.index+1)+'</b> '+players(here.people)+'</p>'+
    (names.length ? '<ul class="names">'+names.join('')+'</ul>' : '')+
    (unnamed > 0 ? '<p class="quiet">'+(names.length ? '+ ' : '')+players(unnamed)+' with no name shown</p>' : '')+
    '</section>'
}

function list(f,label) {
  const rows = roomsOf(f.answer,f.city,f.here,f.cap)
  if (!rows.length) return ''
  return '<section class="rooms"><h3>Rooms in '+escape(label(f.city))+'</h3><ul>'+rows.map(r=>
    '<li'+(r.here ? ' class="here"' : r.full ? ' class="full"' : '')+'><span class="name">Room '+(r.index+1)+'</span>'+
    '<span class="n">'+count(r.people)+(f.cap ? '<small>/'+count(f.cap)+'</small>' : '')+'</span>'+
    (r.here ? '<span class="tag">You’re here</span>'
      : r.full ? '<span class="tag">Full</span>'
      : f.joining === r.index ? '<span class="tag">Joining…</span>'
      : '<button type="button" data-act="join" data-room="'+r.index+'" aria-label="Join room '+(r.index+1)+'">'+
        marks.join+'<span>Join</span></button>')+'</li>').join('')+'</ul></section>'
}

function invite(f) {
  if (!f.here) return ''
  return '<section class="invite"><button type="button" class="go" data-act="invite">'+marks.share+
    '<span>'+(f.share ? 'Invite a friend' : 'Copy invite link')+'</span></button></section>'
}

// The fork's own switches (crowd/prefs.js): how everyone else shows and
// plays with the player. Each a button of its own, on and off in place.
function settings(f) {
  if (!f.prefs) return ''
  const row = k=>{
    const on = !!f.prefs[k], said = MP_LABELS[k]
    return '<li><button type="button" class="pref'+(on ? ' on' : '')+'" data-act="pref" data-pref="'+k+'"'+
      ' aria-pressed="'+on+'" aria-label="'+said.label+(on ? ': on' : ': off')+'">'+
      '<span class="name">'+said.label+'</span><span class="hint">'+said.hint+'</span>'+
      '<span class="state" aria-hidden="true">'+(on ? 'On' : 'Off')+'</span></button></li>'
  }
  return '<section class="settings"><h3>How the others show</h3><ul>'+row('near')+row('solid')+row('webs')+'</ul></section>'
}
