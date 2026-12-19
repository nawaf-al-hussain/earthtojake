// The cards a player course shows: the finish, with the time and the best
// this browser has run it in; Publish, and the published course's link, with
// a Copy button; and a short note at the top of the screen. Each card is a dialog over a still
// frame, worked by mouse, touch and keys: R retries, Esc takes the way out,
// Enter the first button.
import { time } from '../routes/hud.js'
import { check, reasons, tidy, longest } from '../routes/names.js'
import { cityName } from '../../map.js'
import { glyphs } from './maker.js'
import { NAME, DAILY } from './net.js'
import './card.css'

const kbd = k => '<kbd>'+k+'</kbd>'

function dialog(cls) {
  const node = document.createElement('dialog')
  node.className = 'ink-course '+cls
  document.body.append(node)
  return node
}

// Keys while a card is up go to the card alone: the game behind is still.
function keys(node,{retry,away,first}) {
  const handle = e => {
    if (!node.open) return
    if (e.target.matches?.('input')) {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); away() }
      return
    }
    e.stopPropagation()
    if (e.type !== 'keydown' || e.repeat) return
    if (e.code === 'KeyR' && retry) { e.preventDefault(); retry() }
    else if (e.code === 'Escape') { e.preventDefault(); away() }
    else if (e.code === 'Enter' && !e.target.matches?.('button')) { e.preventDefault(); first()?.click() }
  }
  addEventListener('keydown',handle,{capture:true})
  addEventListener('keyup',handle,{capture:true})
  node.addEventListener('cancel',e=>{ e.preventDefault(); away() })
}

// The finish. `result`: the race's ({time, record, previous}). `own`: the
// player made it and has just tried it, and may publish it now. `acts`:
// {retry, edit, publish, own, roam}.
export function finishCard(acts) {
  const node = dialog('finish')
  let mine = false
  keys(node,{retry:()=>acts.retry(),away:()=>mine ? acts.edit() : acts.roam(),first:()=>node.querySelector('footer button')})
  node.addEventListener('click',e=>{
    const act = e.target.closest('[data-act]')?.dataset.act
    if (act) acts[act]?.()
  })
  return {
    show(result,{own,where}) {
      mine = own
      // Nothing on a first finish; after that, how it stands to the best.
      const before = result.previous?.at(-1)
      const best = !before ? '' : result.record ? 'New best, from '+time(before) : 'Best '+time(before)
      node.innerHTML = `<article>
        <header><h2>${own ? 'Cleared' : 'Finish'}<small>${own ? 'Your course' : 'Player course'} · ${where}</small></h2></header>
        <div class="clock"><time>${time(result.time)}</time></div>
        <p class="line">${own ? 'Publish it, with your best time first on its board.' : best}</p>
        ${own && best ? `<p class="line small">${best}</p>` : ''}
        <footer>${own ? `
          <button type="button" data-act="publish" class="main">${glyphs.share}<span>Publish</span></button>
          <button type="button" data-act="retry">${glyphs.undo}<span>Try again</span>${kbd('R')}</button>
          <button type="button" data-act="edit">${glyphs.move}<span>Back to editing</span>${kbd('Esc')}</button>` : `
          <button type="button" data-act="retry" class="main">${glyphs.undo}<span>Retry</span>${kbd('R')}</button>
          <button type="button" data-act="own">${glyphs.place}<span>Make your own</span></button>
          <button type="button" data-act="roam">${glyphs.play}<span>Free roam</span>${kbd('Esc')}</button>`}
        </footer></article>`
      if (!node.open) node.showModal()
      node.querySelector('footer .main')?.focus({preventScroll:true})
    },
    hide() { if (node.open) node.close() },
    get open() { return node.open },
    node
  }
}

// Publish: a course goes on the list under a name, with its maker's best
// test run first on its board. A player with no name on the boards gives
// one here, the board's way. Then the same card says it is published, with
// its link to copy, and the ways on: play it, or back to the city.
// Published, a course is not edited again and stays on the list.
// `acts`: {back() (closed before publishing), author() (the player's name
// on the boards, or ''), publish(name, author) (resolves to {course, link}
// or {error, reason}), play(), home()}. Closed once published, the card goes back to the city.
export function publishCard(acts) {
  const node = dialog('publish')
  let url = '', step = 'form', sending = false, named = ''
  const away = () => step === 'form' ? acts.back() : acts.home()
  keys(node,{away,first:()=>node.querySelector(`[data-step="${step}"] footer .main`)})
  node.innerHTML = `<article>
    <header><h2><span class="title">Publish</span><small>Your course · ${cityName()}</small></h2>
      <button type="button" data-act="close" class="close" aria-label="Close">${glyphs.close}</button></header>
    <form data-step="form" novalidate>
      <p class="line small lead"></p>
      <label class="field"><span>Course name</span><input class="text" name="name" type="text" maxlength="${NAME}"
        autocomplete="off" autocapitalize="words" autocorrect="off" spellcheck="false" enterkeyhint="done"></label>
      <label class="field author"><span>Your name on the boards</span><input class="text" name="author" type="text"
        maxlength="${longest}" autocomplete="off" autocapitalize="words" autocorrect="off" spellcheck="false" enterkeyhint="done"></label>
      <footer><button type="submit" data-act="publish" class="main">${glyphs.share}<span>Publish</span></button></footer>
      <p class="line small told" role="status"></p>
    </form>
    <section data-step="done" hidden>
      <p class="line small lead"></p>
      <label class="field"><span>Course link</span><input class="link" type="text" readonly spellcheck="false" autocomplete="off"></label>
      <div class="row">
        <button type="button" data-act="copy">${glyphs.done}<span>Copy link</span></button>
        <button type="button" data-act="send" hidden>${glyphs.share}<span>Share…</span></button>
      </div>
      <p class="line small said" role="status"></p>
      <footer>
        <button type="button" data-act="play" class="main">${glyphs.play}<span>Play course</span></button>
        <button type="button" data-act="home">${glyphs.move}<span>Back to the city</span>${kbd('Esc')}</button>
      </footer>
    </section></article>`
  const get = q => node.querySelector(q)
  const form = get('form'), {name,author} = form.elements, told = form.querySelector('.told')
  const press = get('[data-act="publish"]'), field = get('.link'), said = get('.said'), send = get('[data-act="send"]')
  function view(next) {
    step = next
    for (const part of node.querySelectorAll('[data-step]')) part.hidden = part.dataset.step !== next
    get('.title').textContent = next === 'form' ? 'Publish' : 'Published'
    get('.close').setAttribute('aria-label',next === 'done' ? 'Back to the city' : 'Close')
    // Typing waits for a tap on a touch screen, where a field's focus brings
    // up the keyboard over the card.
    const typed = next === 'form' && !matchMedia('(pointer: coarse)').matches
    get(`[data-step="${next}"] ${typed ? 'input:not([hidden] *)' : 'footer .main'}`)?.focus({preventScroll:true})
  }
  async function copy() {
    let done = false
    try { await navigator.clipboard.writeText(url); done = true } catch {
      field.focus()
      field.select()
      try { done = document.execCommand('copy') } catch {}
    }
    said.textContent = done ? 'Copied. Paste it anywhere.' : 'Select the link and copy it.'
    if (done) get('[data-act="copy"] span').textContent = 'Copied'
  }
  // Published: the course's link, and the ways on. `theirs`: the same
  // course was on the list already, put there by another browser.
  function published(course,link,time,theirs = false) {
    named = course.name
    url = link
    field.value = link
    said.textContent = ''
    get('[data-act="copy"] span').textContent = 'Copy link'
    send.hidden = !navigator.share || !matchMedia('(pointer: coarse)').matches
    get('[data-step="done"] .lead').textContent = theirs
      ? 'This course was on the list already, as “'+course.name+'”'+(course.author ? ' by '+course.author : '')+'. Play it for a place on its board.'
      : '“'+course.name+'” is on the course list'+(time ? ', with your '+time+' first on its leaderboard.' : '.')
    view('done')
  }
  const say = (text,bad = false)=>{ told.textContent = text; told.classList.toggle('bad',bad) }
  async function submit() {
    if (sending) return
    const picked = check(name.value,NAME), who = check(author.value)
    if (picked.error) { name.focus(); return say(picked.error === 'long' ? 'Use at most '+NAME+' characters.' : reasons[picked.error],true) }
    if (who.error) { author.focus(); return say(reasons[who.error],true) }
    name.value = picked.name
    author.value = who.name
    sending = true
    press.disabled = true
    say('Publishing…')
    const reply = await acts.publish(picked.name,who.name)
    sending = false
    press.disabled = false
    if (reply.course) {
      say('')
      return published(reply.course,reply.link,reply.time,reply.theirs)
    }
    const why = {name:()=>reasons[reply.reason] || reasons.blocked,
      author:()=>'Your name: '+(reasons[reply.reason] || reasons.blocked),
      limit:()=>'That is '+DAILY+' courses today. Publish more tomorrow.',
      course:()=>'This course doesn’t fit the city.',
      run:()=>'Your run didn’t count on the server. Try it again, then publish.',
      offline:()=>reply.reason === 'ticket' ? 'Your run began while the game was offline. Try it again online, then publish.'
        : 'Couldn’t reach the server. Try again.',
      busy:()=>'Just a moment. Try again in a few seconds.',
      none:()=>'Publishing isn’t available here.'}[reply.error]
    say(why ? why() : 'Couldn’t reach the server. Try again.',true)
    ;(reply.error === 'author' ? author : name).focus()
  }
  node.addEventListener('click',async e=>{
    const act = e.target.closest('[data-act]')?.dataset.act
    if (act === 'close') away()
    else if (act === 'copy') copy()
    else if (act === 'send') {
      try { await navigator.share({url}) } catch { /* Closed, or not allowed. */ }
    }
    else if (act === 'play') acts.play()
    else if (act === 'home') acts.home()
  })
  form.addEventListener('submit',e=>{ e.preventDefault(); submit() })
  name.addEventListener('input',()=>{ const t = tidy(name.value,NAME); if (t !== name.value) name.value = t })
  author.addEventListener('input',()=>{ const t = tidy(author.value); if (t !== author.value) author.value = t })
  field.addEventListener('focus',()=>field.select())
  return {
    // Before publishing: `time`, the run that goes up with it, as the clock
    // shows it. Or, for a course this browser published, `published`:
    // {course, link}, its page again.
    show({time:shown,published:done} = {}) {
      say('')
      if (done) published(done.course,done.link)
      else {
        name.value = ''
        const known = acts.author()
        author.value = known
        form.querySelector('.author').hidden = !!known
        get('[data-step="form"] .lead').textContent = shown ? 'It goes on the course list with your '+shown+
          ' first on its leaderboard.' : ''
      }
      if (!node.open) node.showModal()
      view(done ? 'done' : 'form')
    },
    hide() { if (node.open) node.close() },
    get open() { return node.open },
    get step() { return step },
    get link() { return url },
    node
  }
}

// A short line at the top of the screen, for a moment or until taken down.
export function toast() {
  const node = document.createElement('p')
  node.className = 'ink-course-note'
  node.setAttribute('role','status')
  document.body.append(node)
  let timer = 0
  return {
    show(text,ms=3200) {
      node.textContent = text
      node.classList.add('on')
      clearTimeout(timer)
      if (ms) timer = setTimeout(()=>node.classList.remove('on'),ms)
    },
    hide() { clearTimeout(timer); node.classList.remove('on') }
  }
}
