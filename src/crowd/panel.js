// The Multiplayer panel: the count of players in the corner opens it, over
// the game or on the pause card, in the pause dialog's panel (overlay.js
// offer, at 'crowd'). What it shows is card.js's. While it is open it asks
// how full the city's rooms are every so often (/crowd/rooms), and reads
// this player's own room from the crowd each second. A Join moves the
// player to that room without leaving the city; an invite shares a link
// to their room, or copies it where the page cannot share.
import './panel.css'
import {card} from './card.js'
import {inviteLink} from './rooms.js'
import {prefs} from './prefs.js'

export const EVERY = 10000   // ms between asking how full the rooms are

// `online`: whether the player is in multiplayer ({on}), and `toggle()`
// to flip it: Single player and Play multiplayer each go one way only. `people()`: the crowd in play (crowd/index.js), or null.
// `live()`: everyone playing now, or null. `city`, `cities`: this page's
// city and all of them ({name, label}). `fetch`: for the counts.
export function multiplayerPanel({online,toggle,people,live = ()=>null,city,cities,fetch = globalThis.fetch.bind(globalThis)}) {
  const node = document.createElement('div')
  node.className = 'crowd-card'
  node.setAttribute('role','group')
  node.setAttribute('aria-labelledby','crowd-title')
  // `joining`: the room asked for and not yet in, given up on after a
  // while or when the crowd says why it is elsewhere.
  let back = ()=>{}, close = ()=>{}, from = 'menu', answer = null, cap = null, joining = null, joinedAt = 0, said = '', sayUntil = 0
  let ticker = 0, asker = 0, asked = 0, last = ''
  // The fork's own switches (crowd/prefs.js): how the others show and play.
  const set = prefs()

  async function ask() {
    clearTimeout(asker)
    if (!showing() || !online.on) return
    const turn = ++asked
    try {
      const response = await fetch('/crowd/rooms',{cache:'no-store'})
      const text = response.ok ? await response.text() : ''
      if (turn !== asked) return
      if (text === 'off') answer = 'off'
      else if (text) {
        answer = JSON.parse(text)
        cap = answer.cap ?? cap
      }
    } catch {}
    paint()
    if (showing()) asker = setTimeout(ask,EVERY)
  }
  // Open, and in a dialog on show: else the timers stop until it opens again.
  const showing = ()=>node.isConnected && !!node.closest('dialog[open]') && !node.closest('[hidden]')

  function tell(text,time = 6000) {
    if (text) joining = null
    said = text
    sayUntil = performance.now()+time
    paint()
  }
  function paint() {
    if (!node.isConnected) return
    const crowd = people()
    const here = online.on ? crowd?.room?.() ?? null : null
    if (here && joining === here.index || performance.now()-joinedAt > 8000) joining = null
    if (said && performance.now() > sayUntil) said = ''
    const html = card({on:online.on,from,live:live(),answer,here,city,cities,cap,joining,say:said,
      share:typeof navigator.share === 'function',prefs:set.all()})
    if (html === last) return
    last = html
    // The same button keeps the focus as the card is drawn again.
    const focus = document.activeElement, kept = node.contains(focus) ? key(focus) : null
    node.innerHTML = html
    const again = kept && node.querySelector(kept)
    if (again) again.focus({preventScroll:true})
    // Single player and Play multiplayer hand the focus to each other.
    else if (kept) node.querySelector(/solo|multi/.test(kept) ? '[data-act="multi"],[data-act="solo"]' : '[data-act="back"],[data-act="close"]')
      ?.focus({preventScroll:true})
  }
  const key = b=>b.dataset?.room !== undefined ? '[data-room="'+b.dataset.room+'"]'
    : b.dataset?.pref ? '[data-pref="'+b.dataset.pref+'"]'
    : b.dataset?.act ? '[data-act="'+b.dataset.act+'"]' : null

  async function share() {
    const here = people()?.room?.()
    if (!here) return
    const url = inviteLink(location.href,here.city,here.index)
    const label = cities.find(c=>c.name === here.city)?.label ?? here.city
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({title:'Swingverse',text:'Swing with me in '+label+', room '+(here.index+1),url})
        return
      } catch (e) {
        if (e?.name === 'AbortError') return
      }
    }
    try {
      await navigator.clipboard.writeText(url)
      tell('Link copied · Anyone who opens it joins your room if there is space')
    } catch {
      tell(url,20000)
    }
  }

  node.addEventListener('click',e=>{
    const hit = e.target.closest('[data-act]')
    if (!hit) return
    const act = hit.dataset.act
    if (act === 'back') return back()
    if (act === 'close') return close()
    if (act === 'solo' || act === 'multi') {
      if (online.on !== (act === 'multi')) toggle()
      answer = null
      said = ''
      if (online.on) ask()
      return paint()
    }
    if (act === 'invite') return share()
    if (act === 'pref') {
      set.set(hit.dataset.pref, !set[hit.dataset.pref])
      return paint()
    }
    if (act === 'join') {
      const index = Number(hit.dataset.room)
      const crowd = people()
      if (!crowd?.join) return
      joining = index
      joinedAt = performance.now()
      tell('',0)
      crowd.join(index)
      paint()
      // The counts again a moment after, with the move in them.
      clearTimeout(asker)
      asker = setTimeout(ask,1500)
    }
  })

  return {node,label:'Multiplayer',
    // Into the menu's panel. `origin` is where it was opened from: 'play'
    // when straight from the game, with an X back to it (`shut`).
    open(panel,done,origin = 'menu',shut = done) {
      back = done
      close = shut
      from = origin
      last = ''
      panel.append(node)
      paint()
      clearInterval(ticker)
      ticker = setInterval(()=>{
        if (!showing()) {
          clearInterval(ticker)
          clearTimeout(asker)
          return
        }
        paint()
      },1000)
      ask()
      node.querySelector('[data-act="back"],[data-act="close"]')?.focus({preventScroll:true})
    },
    // A line for the player, such as a room that was full, shown here if
    // the panel is open.
    tell}
}
