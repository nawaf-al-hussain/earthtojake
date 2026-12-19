// The community's part of the course list (live.js holds the list and each
// city's own course): the way to make one, then the courses players have
// published in either city, as a leaderboard lists its rows: place, name,
// author and city, its best time, and how many players have finished it.
// The course raced now is marked. Loaded the first time the list opens; its styles
// come with the list, so nothing moves as it arrives.
import { list } from './net.js'
import { time } from '../routes/hud.js'
import { cityName } from '../../map.js'

const finished = n => (Number.isSafeInteger(n) ? n : 0).toLocaleString('en-US')+' finished'

// `node`: the community's part of the list. `host`: {current() ({code, id}
// of a course raced now, or null), race(course), make()}, each choice
// closing the list (`close`).
export function picker(node,host,close) {
  const whole = node.parentNode
  let got = null, asking = null

  const cell = (tag,cls,text) => {
    const e = document.createElement(tag)
    e.className = cls
    e.textContent = text
    return e
  }
  // The best time on the course's board over the count of who finished it.
  function tally(node,{best,finished:n}) {
    const top = cell('span','best',Number.isSafeInteger(best) ? time(best) : '')
    if (top.textContent) top.prepend(cell('small','','Best '))
    node.replaceChildren(...top.textContent ? [top] : [],cell('span','count',finished(n)))
  }
  function row(rank,name,by,course,on) {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = 'row'
    b.setAttribute('role','menuitemradio')
    b.setAttribute('aria-checked',String(!!on))
    const what = cell('span','what','')
    what.append(cell('span','name',name),cell('span','by',by))
    const done = cell('span','done','')
    tally(done,course)
    b.append(cell('span','rank',rank),what,done)
    return b
  }
  function act(text,go,stay = false) {
    const b = cell('button','act',text)
    b.type = 'button'
    b.setAttribute('role','menuitem')
    b.addEventListener('click',e=>{ e.preventDefault(); if (!stay) close(); go() })
    return b
  }

  function paint() {
    const now = host.current()
    const items = [cell('h3','','Community courses'),act('+ Make a course',host.make)]
    if (!got) items.push(cell('p','note','Loading…'))
    else if (got.error === 'offline') {
      items.push(cell('p','note','Can’t reach the course list right now.'),act('Try again',()=>{ got = null; open() },true))
    } else if (!got.courses?.length) {
      items.push(cell('p','note','None yet. Yours could be the first.'))
    } else got.courses.forEach((c,i)=>{
      const by = [c.author,cityName(c.city)].filter(Boolean).join(' · ')
      const b = row(String(i+1),c.name,by,c,now?.id ? now.id === c.id : !!now?.code && now.code === c.code)
      b.dataset.course = c.id
      b.addEventListener('click',e=>{ e.preventDefault(); close(); host.race(c) })
      items.push(b)
    })
    node.replaceChildren(...items)
    // Each city's own course, with its best time and count.
    for (const main of got?.mains ?? []) {
      const done = whole.querySelector(`[data-city="${main.city}"] .done`)
      if (done) tally(done,main)
    }
  }

  // Each opening asks afresh: the list is cached at the edge for seconds.
  function open() {
    paint()
    asking ??= list().then(reply=>{
      asking = null
      got = reply.error === 'none' ? {courses:[]} : reply
      if (!whole.hidden) paint()
    })
    return asking
  }
  return {open,paint,get list(){return got}}
}
