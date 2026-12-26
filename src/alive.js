// A page the browser ended. While it is in sight a page keeps a note in the
// tab's own storage: its city, the last loading stage it reached and when,
// and when it last wrote. It takes the note away as it is hidden or left,
// so a note still there when the tab opens the game again is of a page
// that ended in sight without a word: the browser ended it, as an iPhone
// does a page that holds too much (island/index.js). That page is counted
// then, once, by the page that found its note (vitals.js):
//   manhattan input 5         its city, its last stage, the seconds since
//   manhattan input 5 h500    what it held on the graphics card at its last
//                             word, once it could tell (render/held.js)
//   manhattan input 5 v3f     the release it was of (marked, below): the
//                             page that counts it may be of a later one
//   manhattan input 5 crowd   it was with everyone else in the city
//   manhattan input 5 again   the page before it in the tab was ended too
//   manhattan input 5 tile    in play, the last heavy thing it was about to
//                             do (acts, below), begun within two seconds of
//                             its last word; idle: nothing so late
// The note holds nothing else, and goes with the tab.
export const key='swing-alive'
// The crowd's own mark in the same storage, there while this tab is in the
// room and, on a phone, from when the others begin to be made
// (crowd/index.js, mark()). A page that ends without a word leaves it, so
// one that opens with it there is not with the crowd by it (main.js).
export const room='swing-crowd'
// The stages a note can hold; start: a page that has reached none yet.
export const reaches=['start','page','scene','world','frame','input']
// The seconds from the stage to the last word, each band by its lower edge.
export const lasted=['0','5','10','15','20','30','60','120','300','600']
// The megabytes a page held on the graphics card, each band by its lower
// edge: from what a phone holds with ease to what no phone keeps.
export const helds=['0','200','300','400','500','600','700','800','1000','1500']
// The band of a number of bytes, or null of what is not one.
export const bandOf=bytes=>Number.isFinite(bytes)&&bytes>=0?helds.findLast(edge=>bytes>=Number(edge)*1048576):null
// A release's mark: the first two digits of the commit it was built from
// (vite.config.js), or '' of a build that could not tell. One release in
// 256 has the mark of the release before it.
export const marked=mark=>typeof mark==='string'&&/^[0-9a-f]{2}$/.test(mark)
// A page in sight writes this often (ms), and a note older than recent is
// of another sitting: a tab brought back long after, not a page just ended.
export const beat=2000,recent=10*60e3
// What a page in play does now and then that is heavy for the device, each
// told just before it begins (act, below), so that a page the browser ends
// in the middle of one, or right after, has said which:
//   size    the picture is made again at another size, or the level of
//           detail is stepped (render/index.js, main.js)
//   tile    a tile's or a layer's arrays are sent to the graphics card
//   light   the streamed city's light is baked again
//   others  the other players are made, or their programs compiled (crowd)
//   grow    a builder of the streamed city is started or let go in play
//           (island/pool.js)
//   sound   the audio clock is started, at the first key or tap (sound.js)
//   drop    the streamed city lets go of parts it holds past its room
//           (island/index.js)
// A phone ends pages in Manhattan mostly once the player moves, and these
// are what the city begins to do then. The note keeps the last one and
// when; the page that follows counts it if it began no more than `near` ms
// before the note's last word, and counts `idle` if not. Only a page that
// had drawn its first frame is counted with either.
export const acts=['size','tile','light','others','grow','sound','drop']
export const near=2000
// An act is written into the note at once if it is not the one last
// written, and otherwise no more often than this (ms): the tab's storage is
// written as the page waits.
export const often=250

// store: the tab's storage; release: this build's mark; wall: the time of
// day in ms, which a page that follows another can compare with it.
export function life({store,city,cities,release='',wall=Date.now}){
  const set=value=>{try{value===null?store.removeItem(key):store.setItem(key,value)}catch{/* Storage can be refused. */}}
  let died=null,before=0,ended=0,stale=false
  try{stale=store.getItem(room)==='in'}catch{/* Storage can be refused. */}
  const crowd=()=>{try{return !stale&&store.getItem(room)==='in'}catch{return false}}
  try{
    const note=JSON.parse(store.getItem(key)??'null'),t=wall()
    if(note&&cities.includes(note.city)&&reaches.includes(note.stage)&&Number.isFinite(note.at)&&Number.isFinite(note.t)&&
      note.t>=note.at&&t>=note.t&&t-note.t<=recent){
      // A note from before pages told what they held has no band, and one
      // from before they told their release has no mark.
      died=note.city+' '+note.stage+' '+lasted.findLast(edge=>note.t-note.at>=Number(edge)*1000)+
        (helds.includes(note.h)?' h'+note.h:'')+(marked(note.v)?' v'+note.v:'')+(note.c===1?' crowd':'')+(note.n>0?' again':'')+
        // A note from before pages told their acts has no `a`, and no word of one.
        (typeof note.a!=='string'||!['frame','input'].includes(note.stage)?'':
          acts.includes(note.a)&&Number.isFinite(note.w)&&note.w<=note.t&&note.t-note.w<=near?' '+note.a:' idle')
      before=1
      ended=note.n>0?2:1
    }
  }catch{/* No note, or not one of ours. */}
  let stage='start',at=wall(),shown=true,over=!cities.includes(city),held=null
  // The last act the page was about to make and when ('' and 0: none yet),
  // the one last written and when the note was.
  let doing='',since=0,wrote='',last=-Infinity
  // The band of what the page holds, once it can tell; until then the note
  // has none.
  const band=()=>{try{return bandOf(held?.())??undefined}catch{return undefined}}
  const write=()=>{
    if(!shown||over)return
    wrote=doing
    last=wall()
    set(JSON.stringify({city,stage,at,t:last,n:before,h:band(),...(marked(release)?{v:release}:{}),...(crowd()?{c:1}:{}),a:doing,w:since}))
  }
  if(over)set(null)
  else write()
  return {
    // What to count of the page before this one, or null.
    died,
    // How many pages before this one the browser ended, one after another:
    // 0, 1, or 2 for more.
    ended,
    // A stage reached.
    stage(name){
      if(!reaches.includes(name)||name===stage)return
      stage=name
      at=wall()
      write()
    },
    // Still here.
    beat:write,
    // What to ask for the bytes the page holds on the graphics card.
    holds(read){held=read},
    // One of acts is about to begin: in the note before it does, unless
    // the same one was written less than `often` ms ago.
    act(name){
      if(!acts.includes(name))return
      doing=name
      since=wall()
      if(name!==wrote||since-last>=often)write()
    },
    // Hidden or left: no note, until it is seen again.
    hid(){
      shown=false
      set(null)
    },
    seen(){
      shown=true
      write()
    },
    // The page failed and has said so itself.
    end(){
      over=true
      set(null)
    }
  }
}
