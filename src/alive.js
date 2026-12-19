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
//   manhattan input 5 crowd   it was with everyone else in the city
//   manhattan input 5 again   the page before it in the tab was ended too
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
// A page in sight writes this often (ms), and a note older than recent is
// of another sitting: a tab brought back long after, not a page just ended.
export const beat=2000,recent=10*60e3

// store: the tab's storage; wall: the time of day in ms, which a page that
// follows another can compare with it.
export function life({store,city,cities,wall=Date.now}){
  const set=value=>{try{value===null?store.removeItem(key):store.setItem(key,value)}catch{/* Storage can be refused. */}}
  let died=null,before=0,ended=0,stale=false
  try{stale=store.getItem(room)==='in'}catch{/* Storage can be refused. */}
  const crowd=()=>{try{return !stale&&store.getItem(room)==='in'}catch{return false}}
  try{
    const note=JSON.parse(store.getItem(key)??'null'),t=wall()
    if(note&&cities.includes(note.city)&&reaches.includes(note.stage)&&Number.isFinite(note.at)&&Number.isFinite(note.t)&&
      note.t>=note.at&&t>=note.t&&t-note.t<=recent){
      // A note from before pages told what they held has no band.
      died=note.city+' '+note.stage+' '+lasted.findLast(edge=>note.t-note.at>=Number(edge)*1000)+
        (helds.includes(note.h)?' h'+note.h:'')+(note.c===1?' crowd':'')+(note.n>0?' again':'')
      before=1
      ended=note.n>0?2:1
    }
  }catch{/* No note, or not one of ours. */}
  let stage='start',at=wall(),shown=true,over=!cities.includes(city),held=null
  // The band of what the page holds, once it can tell; until then the note
  // has none.
  const band=()=>{try{return bandOf(held?.())??undefined}catch{return undefined}}
  const write=()=>{if(shown&&!over)set(JSON.stringify({city,stage,at,t:wall(),n:before,h:band(),...(crowd()?{c:1}:{})}))}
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
