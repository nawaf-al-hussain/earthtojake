// Tallies of the load funnel and of failures: how many pages reached each
// stage, how long loading took, lost graphics contexts, error messages, the
// frame rate pages kept in play, what they held on the graphics card and
// the budget their device gave them, by day, device class and GPU family;
// from iPhones and iPads also by screen and Safari. A request adds to
// counts and leaves no row of its own, so nothing here describes one visit.
import {trouble} from './trouble.js'

const devices=['phone','tablet','desktop']
const families=['apple','adreno','mali','powervr','xclipse','intel','nvidia','amd','software','other','none']
// A city, one of Apple's screens by its short side in CSS pixels (s0: none
// of them) and Safari's major version (v0: another; vapp: the user agent
// named none, as inside another app or another browser on iOS).
const which=/^(?:manhattan|sunset) s(?:0|320|360|375|390|393|402|414|420|428|430|440|744|768|810|820|834|1024|1032) v(?:0|15|16|17|18|19|26|27|28|app)$/
const details={
  stage:/^(?:page|scene|world|frame|input|failed)$/,
  time:/^(?:5|10|20|40|80|more)$/,
  // While loading or in play, as the player saw it; or lost as it was made and
  // saved by a later try, with which, and again once such a page has drawn or
  // has lost that context too.
  lost:/^(?:load|play|saved (?:[2-9]|drawn|lost))$/,
  // Each lost context again, by what the page was doing, its city and whether
  // it was in sight, once more if the browser gave the context back, and once
  // more if its tab had lost one before; and
  // the pages opened right after a loss that drew the game again. On an
  // iPhone or iPad also the step of the load that failed, and the step after
  // which the card first said it had no memory left. On an Android phone or
  // tablet in Manhattan also, for a loss in play: the seconds into play, what
  // was last done on the card, the seconds since the page's last turn to draw
  // and whether Auto was at its lowest.
  loss:/^(?:open|build|draw|early|play) (?:manhattan|sunset) (?:hidden|back|seen|restored|again)$|^(?:manhattan|sunset) returned$|^at (?:made|sent (?:25|50|75|100)|baked|player|programs|drawn|turned|picture) (?:manhattan|sunset)(?: memory)?$|^in (?:0|5|10|20|30) (?:size|bake|tile|none) (?:0|0\.5|2) (?:bottom|above)$/,
  error:/^[\da-f]{8} [\x20-\x7e]{1,80}$/,
  // A page's average frame rate over its first half minute of play, by city.
  rate:/^(?:manhattan|sunset) (?:0|10|15|20|25|30|35|40|45|50|55)$/,
  // The same rate, for a page whose Auto chose where to start, with how.
  start:/^(?:manhattan|sunset) (?:kept|lower|top) (?:0|10|15|20|25|30|35|40|45|50|55)$/,
  view:/^(?:0|8|16|32|64|128) (?:0|20|40|60|80|cut) (?:0|20|40|60|80) (?:0|10|15|20|25|30|35|40|45|50|55)$/,
  floor:/^(?:0|8|16|32|64|128) (?:0|20|40|60|80|cut) (?:0|20|40|60|80) (?:0|10|15|20|25|30|35|40|45|50|55)$/,
  // The same rate, with the main thread's own milliseconds per frame.
  busy:/^(?:manhattan|sunset) (?:0|10|15|20|25|30|35|40|45|50|55) (?:0|5|10|20|30|45)$/,
  // Where a load's time went, at its first frame: by city and the load's
  // time band, each phase's seconds; or only that it was hidden for part
  // of it. And a page hidden or closed while loading: where, after how long.
  took:/^(?:manhattan|sunset) (?:5|10|20|40|80|more) (?:(?:download|stage|city|uploads|draws|rest) (?:0|2|5|15|40)|hidden)$/,
  wait:/^(?:manhattan|sunset) (?:download|stage|city|uploads|draws|rest) (?:5|10|20|40|80|more)$/,
  // What a page held on the graphics card after its first half minute of
  // play, by city: the megabytes of buffers, textures and renderbuffers it
  // had asked for, in bands named by their lower edge.
  held:/^(?:manhattan|sunset) (?:0|200|300|400|500|600|700|800|1000|1500)$/,
  // A page the browser ended while it was in sight, told by the page that
  // followed it in the tab: its city, the last stage it reached, the
  // seconds since, the band of what it held at its last word where it had
  // told (h and the megabytes), whether it was with the crowd, and whether
  // the page before it was ended too. Last, from a page that had drawn:
  // the heavy thing it was about to do within two seconds of its last word
  // (src/alive.js, acts), or idle. v and two digits: the release the page
  // was of (src/alive.js, marked). b0 to b4: from pages of before, which
  // were compared by budget on iPhones and iPads.
  died:/^(?:manhattan|sunset) (?:start|page|scene|world|frame|input) (?:0|5|10|15|20|30|60|120|300|600)(?: h(?:0|200|300|400|500|600|700|800|1000|1500))?(?: b[0-4]| v[0-9a-f]{2})?(?: crowd)?(?: again)?(?: (?:size|tile|light|others|grow|sound|drop|idle))?$/,
  // The budget a page's device gave it, at its first frame, by city: its
  // megabytes, in bands named by their lower edge, and how far into the
  // streamed city that reached (all of it, or the coarsest kind of part
  // held back); or only that the budget was asked for by hand
  // (src/budget.js). From pages of before: the device's class, with -0 to
  // -4 for a page in an arm of the comparison there was.
  budget:/^(?:manhattan|sunset) (?:(?:0|200|400|800|1600) (?:all|fine|mid|base)|(?:full|light|phone|small|ipad|iphone)(?:-[0-4])?|asked)$/,
  // The corner at which a page's card reads a flat field (src/vitals.js,
  // corner), at its first frame, by city; from an iPhone or iPad with its Safari.
  corner:/^(?:manhattan|sunset) (?:first|last)(?: v(?:0|15|16|17|18|19|26|27|28|app))?$/,
  // From an iPhone or iPad, to tell which of them and which browsers lose
  // their pages: a page's first frame (drew), and a page the browser ended,
  // told by the page that followed it (gone), each by city, screen and
  // Safari.
  drew:which,
  gone:which
}
// At most this many different error messages are kept per day. A flood of
// invented messages cannot grow the table past it.
const messages=400
const count=`INSERT INTO load_counts (day,device,gpu,kind,detail,n)
  SELECT ?1,?2,?3,?4,?5,1
  WHERE ?4!='error'
    OR (SELECT COUNT(*) FROM load_counts WHERE day=?1 AND kind='error')<${messages}
    OR EXISTS(SELECT 1 FROM load_counts WHERE day=?1 AND device=?2 AND gpu=?3 AND kind=?4 AND detail=?5)
  ON CONFLICT(day,device,gpu,kind,detail) DO UPDATE SET n=n+1`
const date=ms=>new Date(ms).toISOString().slice(0,10)
const day=86400000

function valid(p){
  return p?.version===1&&Object.keys(p).length===4&&devices.includes(p.device)&&families.includes(p.gpu)&&
    Array.isArray(p.events)&&p.events.length>0&&p.events.length<=6&&
    p.events.every(e=>Array.isArray(e)&&e.length===2&&Object.hasOwn(details,e[0])&&
      typeof e[1]==='string'&&details[e[0]].test(e[1]))
}

function reply(status){
  return new Response(null,{status,headers:{'Cache-Control':'no-store'}})
}

// `send` (tally.js), when given, takes the tallies to be added a few seconds
// later with others, and the request is answered at once. The 90 days are
// kept by the schedule (sweep, below), not here.
export async function vitals(request,db,now=Date.now(),{send}={}){
  const size=Number(request.headers.get('Content-Length'))
  if(!db||request.method!=='POST'||request.headers.get('Origin')!==new URL(request.url).origin||
    request.headers.get('Content-Type')?.split(';')[0]!=='application/json'||
    !(size>0&&size<=1024))return reply(404)
  const p=await request.json().catch(()=>null)
  if(!valid(p))return reply(400)
  try{
    const today=date(now)
    if(send){
      send(p.events.map(([kind,detail])=>({table:'count',row:{day:today,device:p.device,gpu:p.gpu,kind,detail,n:1}})))
      return reply(204)
    }
    const add=db.prepare(count)
    await db.batch(p.events.map(([kind,detail])=>add.bind(today,p.device,p.gpu,kind,detail)))
    return reply(204)
  }catch(error){
    trouble('vitals',error)
    return reply(503)
  }
}

// Keeps 90 days of tallies: run on the schedule, it takes off the days
// before them, through the key's first column.
export function sweep(db,now=Date.now()){
  return db.prepare('DELETE FROM load_counts WHERE day<?').bind(date(now-89*day)).run()
}
