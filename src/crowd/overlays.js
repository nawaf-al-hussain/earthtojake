// The fork's overlays over the crowd: friend locator chips, a link chip,
// the roster, chat bubbles and the emote bar. All of them DOM, riding the
// crowd's own per-frame draw: nothing here touches the game's scene or its
// renderers, and everything goes away with the crowd (stop()).
//
// The locator: a chip over everyone near enough to matter, never depth
// tested — a swing game loses people fast, and now nobody stays lost. On
// screen, a small diamond, the name and the live distance; off screen or
// behind the camera, the chip clamps to the viewport edge as a chevron
// pointing their way.
//
// The friend: tap a name in the roster and that one player rides apart in
// green — found past the chips' reach too, kept until they leave the room,
// their metres going quiet to '…' when their states go quiet. What may be
// picked and what the chip says lives in locator.js, pure and tested; the
// wire carries nothing new.
//
// The link chip: a live round-trip to /crowd every few seconds (the room's
// own plain answer, before any socket) and the colour of the dot by how
// steady the room's frames arrive. Clicking it opens the roster.
//
// Chat & emotes: keys 1-6 send an emote, Enter opens a one-line input, and
// both ride the room's CHATS messages (wire.js, room.js) to everyone in the
// room. A bubble pops over the speaker's head for a few seconds — over your
// own, too, from your own position. The input keeps the game's keys out
// while it is open, and gives them back the moment it closes.
import { Vector3 } from 'three'
import { pick, keep, chipLabel } from './locator.js'

const EMOTES = ['HI!', 'NICE!', 'HA HA', 'WOO!', 'FOLLOW ME', 'BYE!']
const BUBBLE_MS = 4200     // how long a bubble hangs over a speaker
const CHIPS = 12           // locator chips at once, nearest first
const CHIP_REACH = 800     // metres: past this, nobody is chipped
const PING_EVERY = 3000    // ms between round trips
const ROSTER_MS = 2000     // roster rebuild cadence while open
const HEAD = 1.9           // metres above the feet, as the name tags use

const css = (el, rules) => { for (const k in rules) el.style[k] = rules[k] }

export function overlays({ names, mine, player, say, stat }) {
  const host = document.createElement('div')
  host.id = 'mp-overlays'
  css(host, { position: 'fixed', inset: '0', pointerEvents: 'none', zIndex: 30,
    fontFamily: 'Barlow, BarlowCondensed, system-ui, sans-serif' })
  document.body.appendChild(host)

  // ---- The link chip and the roster ------------------------------------
  const chip = document.createElement('div')
  css(chip, { position: 'absolute', left: '14px', bottom: '14px', display: 'flex', alignItems: 'center',
    gap: '8px', padding: '7px 12px', borderRadius: '999px', background: 'rgba(16,13,34,.72)',
    color: '#f5efe4', fontSize: '13px', letterSpacing: '.04em', pointerEvents: 'auto', cursor: 'pointer',
    userSelect: 'none', border: '1px solid rgba(245,239,228,.18)', backdropFilter: 'blur(4px)' })
  const dot = document.createElement('span')
  css(dot, { width: '9px', height: '9px', borderRadius: '50%', background: '#7be08a', boxShadow: '0 0 6px rgba(123,224,138,.8)' })
  const chipText = document.createElement('span')
  chipText.textContent = '…'
  chip.append(dot, chipText)
  host.appendChild(chip)

  const roster = document.createElement('div')
  css(roster, { position: 'absolute', left: '14px', bottom: '52px', display: 'none', flexDirection: 'column',
    gap: '4px', padding: '10px 12px', borderRadius: '12px', background: 'rgba(16,13,34,.78)', color: '#f5efe4',
    fontSize: '13px', maxWidth: '220px', border: '1px solid rgba(245,239,228,.18)', backdropFilter: 'blur(4px)' })
  host.appendChild(roster)
  let rosterOpen = false, rosterBuilt = 0, built = 0
  let friend = null       // the picked player's id, or null
  chip.addEventListener('click', () => {
    rosterOpen = !rosterOpen
    roster.style.display = rosterOpen ? 'flex' : 'none'
    rosterBuilt = 0
  })

  // ---- Locator chips ----------------------------------------------------
  const chips = []
  for (let i = 0; i < CHIPS; i++) {
    const el = document.createElement('div')
    css(el, { position: 'absolute', display: 'none', transform: 'translate(-50%,-100%)', whiteSpace: 'nowrap',
      padding: '4px 9px', borderRadius: '999px', background: 'rgba(16,13,34,.66)', color: '#f5efe4',
      fontSize: '12px', letterSpacing: '.03em', border: '1px solid rgba(245,239,228,.14)' })
    const diamond = document.createElement('span')
    css(diamond, { display: 'inline-block', width: '7px', height: '7px', marginRight: '6px', background: '#f2b544',
      transform: 'rotate(45deg)', borderRadius: '1px' })
    const label = document.createElement('span')
    el.append(diamond, label)
    host.appendChild(el)
    chips.push({ el, label, diamond })
  }

  // ---- The friend chip ----------------------------------------------------
  // The picked player rides apart from the crowd's chips: green, drawn every
  // frame they are in the room, dropped the frame they are not. What may be
  // picked and what the chip says is locator.js's to decide, tested there.
  const friendChip = document.createElement('div')
  css(friendChip, { position: 'absolute', display: 'none', transform: 'translate(-50%,-100%)', whiteSpace: 'nowrap',
    padding: '4px 10px', borderRadius: '999px', background: 'rgba(16,13,34,.72)', color: '#f5efe4',
    fontSize: '12px', fontWeight: '600', letterSpacing: '.03em', border: '1px solid rgba(123,224,138,.5)' })
  const friendDiamond = document.createElement('span')
  css(friendDiamond, { display: 'inline-block', width: '7px', height: '7px', marginRight: '6px', background: '#7be08a',
    transform: 'rotate(45deg)', borderRadius: '1px', boxShadow: '0 0 6px rgba(123,224,138,.8)' })
  const friendText = document.createElement('span')
  friendChip.append(friendDiamond, friendText)
  host.appendChild(friendChip)

  // ---- Chat bubbles ------------------------------------------------------
  const bubbles = []
  const bubble = (id, text) => {
    let b = bubbles.find(x => !x.t)
    if (!b) {
      const el = document.createElement('div')
      css(el, { position: 'absolute', display: 'none', transform: 'translate(-50%,-100%)', whiteSpace: 'nowrap',
        padding: '6px 11px', borderRadius: '12px', background: 'rgba(245,239,228,.94)', color: '#1b1730',
        fontSize: '13px', fontWeight: '600', boxShadow: '0 2px 10px rgba(0,0,0,.35)' })
      host.appendChild(el)
      b = { el, t: 0, id: 0, x: 0, y: 0, z: 0, own: false }
      bubbles.push(b)
    }
    b.el.textContent = text
    b.el.style.display = 'block'
    b.el.style.opacity = '1'
    b.t = performance.now() + BUBBLE_MS
    b.id = id
    b.own = id === 0
    if (b.own) { const p = player(); b.x = p.x; b.y = p.y; b.z = p.z }
    else { const s = byId.get(id); if (s) { b.x = s.x; b.y = s.y; b.z = s.z } }
  }

  // ---- The emote bar and the chat input ---------------------------------
  const bar = document.createElement('div')
  css(bar, { position: 'absolute', left: '50%', bottom: '16px', transform: 'translateX(-50%)', display: 'flex',
    gap: '6px', pointerEvents: 'auto' })
  const emoteEls = EMOTES.map((text, i) => {
    const el = document.createElement('div')
    css(el, { padding: '6px 12px', borderRadius: '999px', background: 'rgba(16,13,34,.72)', color: '#f5efe4',
      fontSize: '12px', cursor: 'pointer', userSelect: 'none', border: '1px solid rgba(245,239,228,.18)' })
    el.textContent = (i + 1) + ' ' + text
    el.addEventListener('click', () => fire(text))
    bar.appendChild(el)
    return el
  })
  host.appendChild(bar)

  const input = document.createElement('input')
  input.type = 'text'
  input.maxLength = 64
  input.placeholder = 'say something — Enter to send'
  css(input, { position: 'absolute', left: '50%', bottom: '56px', transform: 'translateX(-50%)', display: 'none',
    width: 'min(420px, 70vw)', padding: '9px 14px', borderRadius: '12px', border: '1px solid rgba(245,239,228,.28)',
    background: 'rgba(16,13,34,.85)', color: '#f5efe4', fontSize: '14px', outline: 'none', pointerEvents: 'auto' })
  host.appendChild(input)
  let inputOpen = false
  const openInput = () => {
    inputOpen = true
    input.style.display = 'block'
    input.value = ''
    requestAnimationFrame(() => input.focus())
  }
  const closeInput = () => {
    inputOpen = false
    input.style.display = 'none'
    input.blur()
  }
  input.addEventListener('keydown', e => {
    e.stopPropagation()
    if (e.key === 'Enter') {
      const text = input.value.trim()
      if (text) fire(text)
      closeInput()
    } else if (e.key === 'Escape') closeInput()
  })
  input.addEventListener('keyup', e => e.stopPropagation())

  const fire = text => {
    if (say(text)) bubble(0, text)
  }
  const key = e => {
    if (inputOpen) return
    const n = /^Digit([1-6])$/.exec(e.code)
    if (n) { fire(EMOTES[n[1] - 1]); e.preventDefault() }
    else if (e.code === 'Enter' && !e.repeat) openInput()
  }
  addEventListener('keydown', key)

  // ---- Per frame ---------------------------------------------------------
  const v = new Vector3()
  const byId = new Map()   // filled by frame(): id -> slot, for bubbles
  const cadence = []       // frame arrival times, for the steadiness dot
  let currentLive = []     // the live array as this frame got it (roster clicks)

  const place = (el, x, y, hidden) => {
    if (hidden) { el.style.display = 'none'; return }
    el.style.display = 'block'
    el.style.left = Math.round(x) + 'px'
    el.style.top = Math.round(y) + 'px'
  }
  const project = (x, y, z, cam) => {
    v.set(x, y, z).project(cam)
    const sx = (v.x * .5 + .5) * innerWidth
    const sy = (-v.y * .5 + .5) * innerHeight
    return { sx, sy, behind: v.z > 1, inView: v.z <= 1 && sx >= 0 && sx <= innerWidth && sy >= 0 && sy <= innerHeight }
  }
  const clampEdge = (sx, sy) => {
    const m = 26
    if (sx < m) sx = m
    if (sx > innerWidth - m) sx = innerWidth - m
    if (sy < m) sy = m
    if (sy > innerHeight - m) sy = m
    return [sx, sy]
  }

  // Called from the crowd's own draw, once a frame, with the camera.
  function frame(t0, live, cam, inRoom) {
    byId.clear()
    for (const s of live) byId.set(s.id, s)
    currentLive = live
    friend = keep(friend, live)
    for (const s of live) if (s.last) cadence.push(s.last)
    while (cadence.length > 120) cadence.shift()

    let sorted = []
    try {
      const pl = player()
      sorted = live.slice().sort((a, b) =>
        Math.hypot(a.x - pl.x, a.y - pl.y, a.z - pl.z) - Math.hypot(b.x - pl.x, b.y - pl.y, b.z - pl.z))
    } catch (e) { host.dataset.debug = 'sorterr ' + (e && e.message) }
    bar.style.display = inRoom ? 'flex' : 'none'
    if (!inRoom) {
      chip.style.display = 'none'
      roster.style.display = 'none'
    } else chip.style.display = 'flex'

    // The link chip: text and dot colour.
    if (inRoom && t0 - stat.asked > PING_EVERY) {
      stat.asked = t0
      const t = performance.now()
      fetch('/crowd', { credentials: 'same-origin', cache: 'no-store' })
        .then(r => { if (!r.ok) throw 0; return r.text() })
        .then(() => { stat.ping = Math.round(performance.now() - t); stat.ok = true })
        .catch(() => { stat.ok = false })
    }
    // Steadiness: how far the last second of frame gaps strays from their
    // own mean — the room sends every 1000/RATE ms; jitter opens the dot.
    let jitter = 0
    if (cadence.length > 10) {
      const gaps = []
      for (let i = 1; i < cadence.length; i++) gaps.push(cadence[i] - cadence[i - 1])
      const mean = gaps.reduce((a, g) => a + g, 0) / gaps.length
      jitter = Math.sqrt(gaps.reduce((a, g) => a + (g - mean) ** 2, 0) / gaps.length)
    }
    const good = stat.ok !== false && stat.ping != null
    const quality = !good ? '#e06c5a' : stat.ping < 90 && jitter < 60 ? '#7be08a' : stat.ping < 170 && jitter < 130 ? '#f2b544' : '#e06c5a'
    dot.style.background = quality
    dot.style.boxShadow = `0 0 6px ${quality}cc`
    chipText.textContent = (stat.ping != null ? stat.ping + ' ms' : 'link…') + ' · ' + live.length + (rosterOpen ? ' in room' : ' here')

    // The roster, rebuilt on open and every ROSTER_MS while open.
    if (rosterOpen && t0 - rosterBuilt > ROSTER_MS) {
      rosterBuilt = t0
      while (roster.firstChild) roster.removeChild(roster.firstChild)
      const head = document.createElement('div')
      css(head, { opacity: '.65', fontSize: '11px', letterSpacing: '.08em', textTransform: 'uppercase' })
      head.textContent = 'in this room — tap a name to find them'
      roster.appendChild(head)
      for (const s of live.slice(0, 24)) {
        const row = document.createElement('div')
        row.textContent = (names.get(s.id) || '·') + (s.id === stat.me ? ' — you' : '')
        if (s.id !== stat.me) {
          css(row, { cursor: 'pointer', userSelect: 'none' })
          if (s.id === friend) css(row, { color: '#7be08a' })
          row.dataset.id = s.id
          row.addEventListener('click', () => {
            const id = Number(row.dataset.id)
            friend = friend === id ? null : pick(id, stat.me, currentLive)
          })
        }
        roster.appendChild(row)
      }
      if (!live.length) {
        const row = document.createElement('div')
        row.textContent = 'nobody yet'
        roster.appendChild(row)
      }
    }

    let c = 0
    try {
      const pl = player()
      for (const s of sorted) {
        if (s.id === friend) continue   // the friend rides apart, in green
        if (c >= chips.length) break
        // Reach is measured from the player, not the camera: an establishing
        // shot can be a kilometre out, but a friend 100 m away is worth
        // finding all the same.
        const d = Math.hypot(s.x - pl.x, s.y - pl.y, s.z - pl.z)
        if (d > CHIP_REACH) break
        const p = project(s.x, s.y + HEAD, s.z, cam)
        const chip2 = chips[c++]
        const name = names.get(s.id) || '·'
        chip2.label.textContent = name + '  ' + Math.round(d) + ' m'
        if (p.inView) {
          chip2.diamond.style.transform = 'rotate(45deg)'
          place(chip2.el, p.sx, p.sy - 6)
        } else {
          const [ex, ey] = clampEdge(p.sx, p.sy)
          chip2.diamond.style.transform = 'rotate(45deg) scale(.8)'
          chip2.diamond.style.opacity = '.55'
          place(chip2.el, ex, ey)
          chip2.diamond.style.opacity = '1'
        }
      }
    } catch { /* a bad frame's numbers: the chips wait for the next one */ }
    for (; c < chips.length; c++) chips[c].el.style.display = 'none'

    // The friend chip: green, apart from the crowd's chips, gone the frame
    // the player is. A quiet player keeps the way and loses the metres; a
    // position the room has not filled yet hides the chip rather than lying.
    let friendShown = false
    if (friend != null && inRoom) {
      try {
        const pl = player()
        const s = byId.get(friend)
        const text = s && chipLabel(names.get(friend) || '·', s, t0, pl.x, pl.y, pl.z)
        if (text) {
          friendText.textContent = text
          const p = project(s.x, s.y + HEAD, s.z, cam)
          if (p.inView) {
            friendDiamond.style.transform = 'rotate(45deg)'
            place(friendChip, p.sx, p.sy - 6)
          } else {
            const [ex, ey] = clampEdge(p.sx, p.sy)
            friendDiamond.style.transform = 'rotate(45deg) scale(.8)'
            place(friendChip, ex, ey)
          }
          friendShown = true
        }
      } catch { /* a bad frame's numbers: the chip waits for the next one */ }
    }
    if (!friendShown) friendChip.style.display = 'none'

    // Bubbles: over the speaker while they last, over you for your own.
    for (const b of bubbles) {
      if (!b.t) continue
      if (t0 > b.t) { b.t = 0; b.el.style.display = 'none'; continue }
      const age = (b.t - t0) / BUBBLE_MS
      b.el.style.opacity = String(Math.min(1, age * 4))
      if (b.own) { const p2 = player(); b.x = p2.x; b.y = p2.y; b.z = p2.z }
      else { const s = byId.get(b.id); if (s) { b.x = s.x; b.y = s.y; b.z = s.z } }
      const p = project(b.x, b.y + HEAD + .55, b.z, cam)
      if (p.inView) place(b.el, p.sx, p.sy)
      else b.el.style.display = 'none'
    }
  }

  function gone(id) {
    if (id === friend) friend = null
    for (const b of bubbles) if (b.id === id) { b.t = 0; b.el.style.display = 'none' }
  }

  function stop() {
    friend = null
    removeEventListener('keydown', key)
    input.blur()
    host.remove()
  }

  return { frame, bubble, gone, stop }
}
