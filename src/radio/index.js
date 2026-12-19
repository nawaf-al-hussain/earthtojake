// The radio: the game's music, live from New York public stations, or the
// game's own score. It loads once play has begun (main.js). Where the radio
// is not offered (stations.js), it offers the score alone.
//
// Under the map, as wide as it, the music's two controls: a switch that
// turns it on and off (as M, and the pause menu's Radio), which says On or
// Off and lights its lamp red on the air; and the tuner's button, which
// says what is on: the station and its level, or Radio, dimmed, while off.
// Paused, they step back with the rest of the HUD; the pause menu has the
// switch. A tap on the tuner's button or U opens the tuner under it,
// turning the radio on if it was off, and the game pauses while it is
// open: Escape, B, a tap outside, the button or U again close it and play
// goes on. Opened from the pause menu (U), closing it returns there. The
// tuner: a power switch (as M), a dial across the FM band, its needle
// dragged or tapped to a station (on the dial, the arrow keys step),
// presets for each, and the station's own site.
//
// Beside the stations is the game's own score, the Soundtrack (sound.js):
// chosen, it fades in as the station fades out, and its phrases are
// fetched then, never before. Where the radio is not offered, it is the
// only thing on the tuner.
//
// A station plays from its own servers, never through the game's. It fades
// in once it comes in; between stations, while the needle moves, there is
// soft static (grain.js). It plays while the page is on show and Music is on; off
// or hidden, the stream is let go, so no data is spent on a tab nobody
// hears. If a station stops sending, the radio tries its other stream, then
// says No signal and tries again now and then; the game goes on without it.
import './radio.css'
import { dial, nearest, signal, playable, perHour, band, country, allowed } from './stations.js'
import { grain } from './grain.js'

const key = 'swing-radio'
const read = () => { try { return localStorage.getItem(key) } catch { return null } }
const write = value => { try { localStorage.setItem(key,value) } catch {} }

// Loudness: in play, under a checkpoint's chime, and in the pause menu.
const LEVEL = {play:.7, dip:.35, menu:.85}
// The static: faintly under a station that plays, and while the needle
// moves between stations. Never while a station is only being asked for.
const BED = .005, STATIC = .06
// Seconds a station takes to fade in once it comes in.
const FADE = .45
// Seconds a live station may stand still; how long one may take to tune
// in; and how long to wait before trying again after No signal.
const STALL = 8, TUNE = 15000, RETRY = 45000

// A small radio, drawn as the game's other marks are (ink.js).
const MARK = '<svg aria-hidden="true" viewBox="0 0 24 24"><path fill-rule="evenodd" d="M2.4 9.6 21.4 8.8l-.3 11.4-18.5.5ZM11 14.8a3 3 0 1 1-6 0 3 3 0 1 1 6 0Zm3-2.6h4.6v1.4H14Zm0 3.2h4.6v1.4H14Z"/><path class="line" d="M5.6 8.8 17.8 2.6"/></svg>'
const WORD = {off:'Off', waiting:'Ready', tuning:'Tuning', live:'Live', down:'No signal'}
// The game's own score, as one more choice beside the stations.
const SCORE = {id:'score', name:'Soundtrack', kind:'Swingverse', score:true}
const mhz = value => value.toFixed(1)
const at = value => (value-band.low)/(band.high-band.low)

// `sound`, the game's (its context, and Music); `paused()`, whether the game
// is; `hold(on)` pauses it or lets it go on; `music()`, Music on or off;
// `keep(node, back)`, the menu's, which holds the radio over its backdrop
// while paused (keep.js).
export function radio({sound, paused, hold, music, keep}) {
  // The stations, none where the radio is not offered, and the score.
  const list = allowed(country()) ? dial() : []
  const sources = [...list, SCORE]
  const home = list.find(s => s.home) ?? list[0]
  let tuned = sources.find(s => s.id === read()) ?? home ?? SCORE
  // Where the needle is, and what the radio is doing: 'off', 'waiting' (for
  // a tap that lets it play), 'tuning', 'live' or 'down'.
  let needle = (tuned.score ? home : tuned)?.mhz ?? band.low, status = 'off'
  let element = null, chain = null, plain = false
  let streams = [], tries = 0, since = 0, last = -1, still = 0, ticks = 0
  let dip = 0, retry = 0, timer = 0, sweep = 0, held = null, moving = false
  // Whether the tuner is open, and whether it paused the game itself.
  let opened = false, solo = false, visible = false
  // Until when a station that has come in is still fading in.
  let fading = 0

  const wanted = () => sound.music && !document.hidden

  // ---- What plays it ----
  function make() {
    const el = new Audio()
    el.crossOrigin = 'anonymous'
    el.preload = 'none'
    el.addEventListener('playing',()=>{ if (status === 'tuning') show('live') })
    el.addEventListener('waiting',()=>{ if (status === 'live') { since = performance.now(); show('tuning') } })
    el.addEventListener('error',()=>{ if (el.getAttribute('src') && status !== 'off') next() })
    // A live stream never ends: one that does has dropped.
    el.addEventListener('ended',()=>{ if (status !== 'off') next() })
    return el
  }
  function play() {
    clearTimeout(retry)
    const ctx = sound.context
    if (!ctx) return show('waiting')
    // The score: the station, if one played, fades out as it fades in.
    if (tuned.score) {
      sound.soundtrack(true)
      fading = performance.now()+FADE*4000
      show('live')
      setTimeout(()=>{ if (tuned.score) { release(); chain?.off() } },FADE*3000)
      return
    }
    sound.soundtrack(false)
    element ??= make()
    if (!chain && !plain) {
      try { chain = grain(ctx,element) } catch { plain = true }
    }
    ctx.resume?.().catch(()=>{})
    chain?.on()
    streams = playable(tuned)
    tries = 0
    load()
  }
  // The lightest stream this browser plays, then the one after.
  function load() {
    const stream = streams[tries]
    if (!stream) return down()
    element.src = stream.url
    since = performance.now()
    last = -1
    still = 0
    show('tuning')
    element.play().catch(error=>{
      // A browser lets a stream start only from a tap or a key: the one after it.
      if (error?.name === 'NotAllowedError' && element.getAttribute('src') === stream.url) {
        release()
        show('waiting')
      }
    })
  }
  function next() {
    if (tuned.score) return
    tries++
    load()
  }
  // Nothing comes: quiet, and try again later.
  function down() {
    release()
    chain?.off()
    show('down')
    retry = setTimeout(()=>{ if (wanted() && status === 'down') play() },RETRY)
  }
  // Let the stream go: stop it and drop its connection.
  function release() {
    if (!element?.getAttribute('src')) return
    element.pause()
    element.removeAttribute('src')
    element.load()
  }
  function stop() {
    clearTimeout(retry)
    release()
    chain?.off()
    show('off')
  }

  // ---- What it sounds like ----
  function loud() {
    return paused() ? LEVEL.menu : performance.now() < dip ? LEVEL.dip : LEVEL.play
  }
  function mix(time = performance.now() < fading ? FADE : undefined) {
    const near = tuned.score ? 0 : signal(Math.abs(needle-tuned.mhz))
    const clear = status === 'live' ? near : 0
    const on = !tuned.score && (status === 'live' || status === 'tuning')
    // No burst as a station is asked for or comes in: static only while the
    // needle moves, and a breath of it under a station that plays.
    const noise = !on ? 0 : (moving ? STATIC*(1-near) : 0)+BED*clear
    if (chain) chain.set({station:clear, noise, loud:on ? loud() : 0},time)
    else if (element) element.volume = on ? loud()*clear : 0
  }

  // ---- While it plays: the level bars, a stall ----
  function tick() {
    if (tuned.score) return
    if (status === 'live' && chain && !paused()) {
      const levels = chain.bars()
      bars.forEach((bar,i)=>bar.style.setProperty('--v',(.2+.8*levels[i]).toFixed(2)))
    }
    if (++ticks % 4) return
    mix()
    if (status === 'live') {
      const t = element.currentTime
      still = t === last ? still+1 : 0
      last = t
      if (still >= STALL) next()
    } else if (status === 'tuning' && performance.now()-since > TUNE) next()
  }
  function watch() {
    const on = !tuned.score && (status === 'live' || status === 'tuning')
    if (on && !timer) timer = setInterval(tick,250)
    if (!on && timer) {
      clearInterval(timer)
      timer = 0
    }
  }

  function show(next) {
    if (next === 'live' && status !== 'live') fading = performance.now()+FADE*4000
    status = next
    mix()
    watch()
    paint()
  }

  // ---- The pill, under the map, and the tuner under it ----
  const root = document.createElement('nav')
  root.className = 'ink-radio'
  root.setAttribute('aria-label',list.length ? 'Radio' : 'Music')
  root.innerHTML = `<div class="radio-bar"><button type="button" class="radio-switch" aria-pressed="false" aria-keyshortcuts="M">`+
    `<i class="lamp"></i><span></span></button>`+
    `<button type="button" class="radio-now" aria-haspopup="dialog" aria-expanded="false" aria-keyshortcuts="U">`+
    `${MARK}<b></b><span class="mhz"></span><em></em>`+
    `<span class="bars" aria-hidden="true"><i></i><i></i><i></i><i></i></span></button></div>`+
    `<section class="radio-tuner" aria-label="Radio tuner" hidden></section>`
  document.body.append(root)
  const pill = root.querySelector('.radio-now'), bars = [...pill.querySelectorAll('.bars i')]
  const onOff = root.querySelector('.radio-switch')
  const tuner = root.lastElementChild
  const scale = Array.from({length:Math.round((band.high-band.low)/.5)+1},(_,i)=>{
    const f = band.low+i*.5, x = (at(f)*100).toFixed(2)
    return `M${x} ${f%2 === 0 ? 1 : f%1 === 0 ? 4 : 6.5}V10`
  }).join('')
  const labels = [88,92,96,100,104,108].map(f=>`<span style="--at:${at(f).toFixed(4)}">${f}</span>`).join('')
  tuner.innerHTML = `
    <button class="radio-close" type="button" aria-label="Close the tuner"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="m6 6 12 12M18 6 6 18"/></svg></button>
    <button class="radio-power" type="button" aria-pressed="false">${MARK}<span>${list.length ? 'Radio' : 'Music'}</span><b></b></button>
    <div class="radio-read">
      <div class="radio-freq"><i class="lamp"></i><b></b><small>FM</small></div>
      <div class="radio-name"><b></b> <span></span></div>
      <div class="radio-site"><a target="_blank" rel="noopener"></a><span></span></div>
    </div>
    <div class="radio-band" role="slider" tabindex="0" aria-label="Tuning dial" aria-valuemin="${band.low}" aria-valuemax="${band.high}"${list.length ? '' : ' hidden'}>
      <div class="radio-glass">
        <svg class="radio-scale" aria-hidden="true" viewBox="0 0 100 10" preserveAspectRatio="none"><path d="${scale}"/></svg>
        <div class="radio-labels" aria-hidden="true">${labels}</div>
        ${list.map(s=>`<i class="radio-mark" data-station="${s.id}" style="--at:${at(s.mhz).toFixed(4)}"></i>`).join('')}
        <i class="radio-needle"></i>
      </div>
    </div>
    <div class="radio-presets" role="group" aria-label="Stations"${sources.length < 2 ? ' hidden' : ''}>${sources.map(s=>
      `<button type="button" data-station="${s.id}" aria-pressed="false"${s.score ? ' class="radio-score"' : ''}><b>${s.name}</b><span>${s.score ? s.kind : mhz(s.mhz)}</span></button>`).join('')}</div>`
  const q = s => tuner.querySelector(s)
  const knob = q('.radio-band'), glass = q('.radio-glass'), power = q('.radio-power')

  function paint() {
    const on = sound.music, score = !!tuned.score, name = list.length ? 'Radio' : 'Music'
    const look = !on ? 'off' : status === 'off' ? 'waiting' : status
    const between = !score && Math.abs(needle-tuned.mhz) > .05
    // The pill.
    root.dataset.status = look
    root.dataset.source = tuner.dataset.source = score ? 'score' : 'radio'
    pill.querySelector('b').textContent = on ? tuned.name : name
    pill.querySelector('.mhz').textContent = on && !score ? mhz(tuned.mhz) : ''
    pill.querySelector('em').textContent = look === 'live' || look === 'waiting' || look === 'off' ? '' : WORD[look]
    pill.setAttribute('aria-label',(!on ? `${name}: off` : score ? `Music, the ${tuned.kind} ${tuned.name}: ${WORD[look]}` :
      `Radio, ${tuned.name} ${mhz(tuned.mhz)} FM: ${WORD[look]}`)+', open the tuner')
    pill.title = `${name}: open the tuner (U)`
    // The switch beside it, in words as well as its lamp.
    onOff.setAttribute('aria-pressed',String(on))
    onOff.setAttribute('aria-label',`${name}: ${on ? 'On' : 'Off'}`)
    onOff.title = `${name} on or off (M)`
    onOff.querySelector('span').textContent = on ? 'On' : 'Off'
    // The tuner.
    tuner.dataset.status = look
    power.setAttribute('aria-pressed',String(on))
    power.setAttribute('aria-label',`${name}: ${on ? 'on' : 'off'}`)
    power.querySelector('b').textContent = on ? 'On' : 'Off'
    q('.radio-freq b').textContent = score ? '' : mhz(needle)
    q('.radio-name b').textContent = between ? '' : tuned.name
    q('.radio-name span').textContent = between ? 'Between stations' : tuned.kind+' · '+WORD[look]
    const link = q('.radio-site a'), stream = !score && ((status === 'live' && streams[tries]) || playable(tuned)[0])
    q('.radio-site').hidden = score
    link.href = tuned.listen ?? ''
    link.textContent = tuned.site ?? ''
    q('.radio-site span').textContent = ' · about '+perHour(stream?.kbps ?? 64)+' MB an hour'
    glass.style.setProperty('--needle',at(needle).toFixed(4))
    knob.setAttribute('aria-valuenow',mhz(needle))
    knob.setAttribute('aria-valuetext',`${mhz(needle)} FM`+(between || score ? '' : `, ${tuned.name}`))
    for (const b of tuner.querySelectorAll('[data-station]'))
      b.setAttribute(b.tagName === 'BUTTON' ? 'aria-pressed' : 'data-on',String(b.dataset.station === tuned.id))
  }

  // ---- Tuning ----
  // The needle sweeps to a station, the static rising as it leaves one and
  // falling as it finds the one after, whose stream is asked for at once, so the
  // static covers its first moments.
  function tune(station) {
    if (!station) return
    // The score has no place on the dial: the needle stays where it was.
    if (station.score) {
      if (station !== tuned) {
        tuned = station
        write(tuned.id)
        if (sound.music && status !== 'off') play()
      }
      return paint()
    }
    const from = needle, to = station.mhz, began = performance.now()
    const time = Math.min(650,250+Math.abs(to-from)*30)
    if (station !== tuned) {
      tuned = station
      write(tuned.id)
      if (sound.music && status !== 'off') play()
    }
    cancelAnimationFrame(sweep)
    moving = Math.abs(to-from) > .05
    const step = t => {
      const k = Math.min(1,Math.max(0,(t-began)/time)), e = k < .5 ? 2*k*k : 1-(-2*k+2)**2/2
      needle = from+(to-from)*e
      if (k >= 1) moving = false
      mix(.05)
      paint()
      if (k < 1) sweep = requestAnimationFrame(step)
    }
    sweep = requestAnimationFrame(step)
  }
  const along = x => {
    const r = glass.getBoundingClientRect()
    return band.low+Math.min(1,Math.max(0,(x-r.left)/r.width))*(band.high-band.low)
  }
  // Drag the needle, or tap the band: let go, and it finds the nearest station.
  knob.addEventListener('pointerdown',e=>{
    if (e.button) return
    cancelAnimationFrame(sweep)
    held = e.pointerId
    moving = true
    knob.setPointerCapture?.(e.pointerId)
    needle = along(e.clientX)
    mix(.05)
    paint()
    e.preventDefault()
  })
  knob.addEventListener('pointermove',e=>{
    if (e.pointerId !== held) return
    needle = along(e.clientX)
    mix(.05)
    paint()
  })
  const letGo = e=>{
    if (e.pointerId !== held) return
    held = null
    tune(nearest(needle,list).station)
  }
  knob.addEventListener('pointerup',letGo)
  knob.addEventListener('pointercancel',letGo)
  // On the dial, the arrow keys step from station to station.
  knob.addEventListener('keydown',e=>{
    const i = tuned.score ? -1 : list.indexOf(tuned)
    const to = {ArrowLeft:i-1, ArrowDown:i-1, ArrowRight:i+1, ArrowUp:i+1, Home:0, End:list.length-1}[e.code]
    if (to === undefined) return
    e.preventDefault()
    tune(list[Math.max(0,Math.min(list.length-1,to))])
  })
  q('.radio-presets').addEventListener('click',e=>{
    const hit = e.target.closest('[data-station]')
    if (!hit) return
    tune(sources.find(s => s.id === hit.dataset.station))
    // A preset turns the radio on, as a car radio's does.
    if (!sound.music) music()
  })
  power.addEventListener('click',()=>music())
  onOff.addEventListener('click',e=>{
    music()
    // The focus leaves after a tap, so Space jumps again; a key keeps it.
    if (e.detail) onOff.blur()
  })

  // ---- Opening and closing the tuner ----
  // From play it pauses the game, which shows the tuner alone over the still
  // frame; from the pause menu it opens over the card.
  const dialog = document.querySelector('.ink-controls dialog')
  function open(focus) {
    if (opened || !visible) return
    solo = !paused()
    // The menu moves the radio into its dialog as it opens (keep.js), so
    // the tuner opens after.
    if (solo) hold(true)
    if (!paused()) { solo = false; return }
    opened = true
    tuner.hidden = false
    root.classList.add('open')
    dialog?.classList.toggle('radio-solo',solo)
    pill.setAttribute('aria-expanded','true')
    // Off, it comes on: the pill is how the radio is found again.
    if (!sound.music) music()
    paint()
    if (focus) (tuner.querySelector('.radio-presets:not([hidden]) [aria-pressed="true"]') ?? power).focus()
  }
  // Closed, and if it paused the game itself and `resume`, play goes on.
  // Says whether it was open.
  function close(resume) {
    if (!opened) return false
    const was = solo
    opened = solo = false
    tuner.hidden = true
    root.classList.remove('open')
    dialog?.classList.remove('radio-solo')
    pill.setAttribute('aria-expanded','false')
    if (root.contains(document.activeElement)) document.activeElement.blur()
    if (resume && was && paused()) hold(false)
    return true
  }
  function toggle(focus) {
    if (opened) close(true)
    else open(focus)
  }
  pill.addEventListener('click',e=>{
    e.preventDefault()
    toggle(e.detail === 0)
    // The focus leaves it, so Space jumps again.
    if (e.detail) pill.blur()
  })
  q('.radio-close').addEventListener('click',()=>close(true))
  // Escape, B, Resume, a click on the backdrop: the menu asks the kept
  // pieces first. Opened from play, it closes and says nothing was, so the
  // game goes on; from the menu it closes, and the menu stays.
  keep(root,()=>{
    const was = solo
    return close(false) && !was
  })
  // A tap on another piece of the HUD closes it, the game still paused.
  // Pause acts as it is, through the menu, as above.
  addEventListener('pointerdown',e=>{
    if (!opened || root.contains(e.target) || e.target === dialog || e.target.closest?.('.corner')) return
    close(false)
  },{capture:true})
  // Shown with the rest of the HUD (H hides it).
  function reveal(on) {
    on = !!on
    if (on === visible) return
    root.classList.toggle('on',visible = on)
    if (!on) close(true)
  }

  // ---- The game's side ----
  // After each change: Music or Sound turned off or on, the menu opened.
  function sync() {
    const want = wanted()
    if (!want && status !== 'off') stop()
    else if (want && (status === 'off' || status === 'waiting') && sound.context) play()
    else mix()
    paint()
  }
  // A checkpoint's chime dips it for a moment.
  function hear(news) {
    if (news.type !== 'pass' || status !== 'live' || tuned.score) return
    dip = performance.now()+1400
    mix()
    setTimeout(mix,1450)
  }
  // The first tap or key lets the stream start, or a refused one.
  for (const type of ['pointerdown','keydown','touchend'])
    addEventListener(type,()=>{
      if (wanted() && (status === 'off' || status === 'waiting') && sound.context) play()
    },{capture:true})
  document.addEventListener('visibilitychange',()=>{
    if (document.hidden) { if (status !== 'off') stop() }
    else if (wanted()) play()
  })

  paint()
  return {sync, hear, show:reveal, toggle, get open(){ return opened }, get status(){ return status }, get station(){ return tuned.id },
    // Whether there are stations here, or the game's own score alone.
    get offered(){ return list.length > 0 }}
}
