// The game in a frame, such as the playable card in a post on X, keeps a
// link in its top-right corner to the full site in a tab of its own. The
// build writes both into the page's first lines of script, which add the
// link to a framed page before the poster; the game never imports this.

// Whether the page is inside a frame. A parent on another origin may refuse
// to be compared: that page is framed too.
export function framed(view=globalThis){
  try{return view.top!==view.self}catch{return true}
}

const escape=text=>String(text).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;')

// An open-in-a-new-tab arrow, drawn with the game's pen.
const arrow='<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" '+
  'stroke-linecap="round" stroke-linejoin="round"><path d="M10.4 4.3 4.4 4.6l-.3 15.3 15.4-.4.3-6"/>'+
  '<path d="m13.7 3.7 6.6-.3-.2 6.6M20.2 3.6l-8.9 8.9"/></svg>'

// A real link, not a script: a browser lets a framed page open one in a
// new tab, and a frame that may not open tabs just ignores it.
export const fullGame=origin=>`<a id="open-full" href="${escape(new URL('/',origin).href)}" target="_blank" rel="noopener" `+
  `aria-label="Open full game"><span>${arrow}<span class="label">Open full game</span></span></a>`

// X frames the card in a sandbox that lets it open tabs but not free them
// of the sandbox, which may not lock the pointer. A tab the link opens on a
// plain click keeps that sandbox, through reloads, and a mouse cannot look
// around there. A click with the new-tab key, or a middle click, is the
// browser's own and opens a free tab. So a plain mouse click on the link
// opens a panel that says how instead. A tap opens the tab as before:
// touch looks around without a lock.

// What the panel says, in one place. `how` takes the new-tab key's name.
export const words={
  title:'Open in a new tab',
  why:"Games opened from X can't use your mouse to look around.",
  how:key=>`Hold <kbd>${key}</kbd> and click Open game to play in a new tab.`,
  open:'Open game',
  copy:'Or copy the link into a new tab',
  button:'Copy link',
  copied:'Copied',
  close:'Close'
}

// Whether a click on a link to the game should open the panel instead of a
// tab: the main button of a mouse, or a key, on a device whose pointer is
// fine, with no new-tab key held. The page's first lines of script carry
// this function as written.
export function plainClick(event,fine){
  if(event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey)return false
  if(event.pointerType==='touch'||event.pointerType==='pen')return false
  return !!fine
}

// The new-tab key where the page runs: ⌘ on a Mac, Ctrl elsewhere. Carried
// as written, as plainClick is.
export function tabKey(nav){
  const platform=nav?.userAgentData?.platform||nav?.platform||''
  return /mac/i.test(platform)?'⌘':'Ctrl'
}

const cross='<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" '+
  'stroke-linecap="round"><path d="M6 6.4 18 17.6M17.7 6.2 6.2 17.8"/></svg>'

// The panel, closed until asked for. Its Open game is a real link, so the
// new-tab key and a middle click work on it as on any other.
export const newTab=(origin,key='Ctrl')=>{
  const href=escape(new URL('/',origin).href)
  return `<div id="new-tab" role="dialog" aria-modal="true" aria-labelledby="new-tab-title"><div class="sheet">`+
    `<button type="button" class="close" aria-label="${words.close}">${cross}</button>`+
    `<h2 id="new-tab-title">${words.title}</h2>`+
    `<p>${words.why} <span class="how">${words.how(key)}</span></p>`+
    `<a class="go" href="${href}" target="_blank" rel="noopener">${arrow}<span>${words.open}</span></a>`+
    `<p class="or">${words.copy}</p>`+
    `<div class="copy"><input readonly value="${href}" aria-label="Link to the game" spellcheck="false">`+
    `<button type="button" data-copied="${words.copied}">${words.button}</button></div>`+
    `</div></div>`
}

// The link's behaviour, run in the framed page's first lines of script with
// the corner link, the panel's markup and the two functions above, as the
// page has no modules yet. Escape, Close or a click outside the panel closes
// it. A plain click on Open game, which would open a tab in the sandbox,
// shows the new-tab key's line again instead.
export function guardLink(link,html,plain,key,view=globalThis){
  const doc=view.document
  const fine=()=>view.matchMedia?.('(pointer: fine)').matches!==false
  let panel=null,copied
  const close=()=>{
    if(!panel)return
    panel.remove()
    panel=null
    clearTimeout(copied)
    link.focus({preventScroll:true})
  }
  // Selected text copies at once, inside the click. A frame that may not
  // do that may still write to the clipboard by its own interface.
  async function copy(button){
    const field=panel.querySelector('input')
    field.focus({preventScroll:true})
    field.select()
    let done=false
    try{done=doc.execCommand('copy')}catch{}
    if(!done)try{
      await view.navigator.clipboard.writeText(field.value)
      done=true
    }catch{}
    if(!done||!button.isConnected)return
    button.textContent=button.dataset.copied
    clearTimeout(copied)
    copied=setTimeout(()=>{button.textContent=button.dataset.label},1800)
  }
  function open(){
    doc.body.insertAdjacentHTML('beforeend',html)
    panel=doc.getElementById('new-tab')
    panel.querySelector('kbd').textContent=key(view.navigator)
    const go=panel.querySelector('.go'),how=panel.querySelector('.how'),button=panel.querySelector('.copy button')
    button.dataset.label=button.textContent
    panel.addEventListener('click',e=>{
      if(e.target===panel||e.target.closest('.close'))return close()
      if(e.target.closest('.copy button'))return void copy(button)
    })
    go.addEventListener('click',e=>{
      if(!plain(e,fine()))return void setTimeout(close)
      e.preventDefault()
      how.classList.remove('nudge')
      void how.offsetWidth
      how.classList.add('nudge')
    })
    go.addEventListener('auxclick',e=>{ if(e.button===1)setTimeout(close) })
    go.focus({preventScroll:true})
  }
  link.addEventListener('click',e=>{
    if(!plain(e,fine()))return
    e.preventDefault()
    if(!panel)open()
  })
  // Before the game's own keys: Escape closes the panel and does no more.
  doc.addEventListener('keydown',e=>{
    if(!panel||e.key!=='Escape')return
    e.preventDefault()
    close()
  })
}
