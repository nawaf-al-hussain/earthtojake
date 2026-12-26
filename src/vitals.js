// Anonymous load funnel and failure counts. Each page reports the stages it
// reaches and any failure as a tally: no session, browser or network ID, no
// user agent, only a coarse device class and GPU family; and from an iPhone
// or iPad, which of Apple's screens it has and which Safari (below).
import {mapName} from './map.js'
import {life,beat,helds,bandOf} from './alive.js'
import {MB} from './budget.js'
export const stages=['page','scene','world','frame','input','failed']
export const families=['apple','adreno','mali','powervr','xclipse','intel','nvidia','amd','software','other','none']
export const devices=['phone','tablet','desktop']
export const times=['5','10','20','40','80','more']
// The frame rate a page kept over its first half minute of play, in bands
// named by their lower edge (55 is 55 to 60, the game's own step rate),
// with the city it was in.
export const rates=['0','10','15','20','25','30','35','40','45','50','55']
export const cities=['manhattan','sunset']
export const rated=30
// What a page held on the graphics card when that half minute was up (kind
// `held`): the megabytes of buffers, textures and renderbuffers it had asked
// for (render/held.js), in bands named by their lower edge, with the city.
// The same band goes in the page's note that it is alive (alive.js), so a
// page the browser ended is counted with what it held.
export {helds}
// What the device gave the page to hold (budget.js), sent once at the first
// frame with the city (kind `budget`): the megabytes of its budget, in
// bands named by their lower edge, and how far into the streamed city that
// reached by then (island/reach.js, account): all of what the distances ask
// for, or the coarsest kind of part it held back. `asked` where ?budget
// chose.
export const budgets=['0','200','400','800','1600']
export const fills=['all','fine','mid','base']
// At which corner of a face the card reads a flat field: the first, where
// the browser let the page say so (render/open.js, first), else the last.
// Counted at the first frame with the city, and from an iPhone or iPad
// with its Safari (below): there the browser writes an index again for
// every draw of such a field read at the last.
export const corners=['first','last']
const FIRST=0x8E4D,PROVOKING=0x8E4F
export function corner(gl){
  if(!gl)return null
  let said=null
  try{said=gl.getExtension('WEBGL_provoking_vertex')&&gl.getParameter(PROVOKING)}catch{/* Not told. */}
  return said===FIRST?'first':'last'
}
// The browser ends about half the pages an iPhone opens in Manhattan. To
// tell which iPhones and which browsers, a page of an iPhone or iPad
// counts twice more, each time with a city, its screen and its browser:
//   drew  at its first frame, with its own city
//   gone  for the page before it in the tab, if the browser ended it, with
//         that page's city: the same device and browser as the page that
//         tells of it
// So `manhattan s390 v18` under gone, over the same under drew, is how often
// that iPhone with that Safari loses its page. The screen is its short side
// in CSS pixels where that is one of Apple's, else s0. The browser is
// Safari's major version, v0 for one off the list, and vapp where the user
// agent names no version: a page inside another app, or another browser on
// iOS. No more of the user agent than that leaves the page.
export const sides=[320,360,375,390,393,402,414,420,428,430,440,744,768,810,820,834,1024,1032]
export const safaris=[15,16,17,18,19,26,27,28]
export const side=short=>'s'+(sides.includes(short)?short:0)
export function safari(agent){
  const version=/Version\/(\d+)/.exec(String(agent??''))
  return !version?'vapp':'v'+(safaris.includes(Number(version[1]))?Number(version[1]):0)
}
// Where Auto chose its own start (graphics.js): from the step kept in this
// browser, from a measure that started lower, or one that left the top.
export const starts=['kept','lower','top']
// The main thread's own milliseconds per drawn frame of that half minute,
// from the start of the game's frame callback to its end, in bands named
// by their lower edge: set against the frame's length, how much of it the
// page's own work (and any call into the graphics driver that waits) takes.
export const busies=['0','5','10','20','30','45']
// In Manhattan, the first view's frame under the loading screen (probe.js):
// its milliseconds, the share of them of a fixed size and the main thread's
// share, in percent, in bands named by their lower edge; 'cut' where the
// fixed share was not measured.
export const views=['0','8','16','32','64','128']
export const fixeds=['0','20','40','60','80']
// Where a load's time went, sent once at its first frame (kind `took`):
//   download  the page's own script, and waiting for the scene's download
//   stage     the graphics context, the stage and its materials
//   city      the city's build (its module's download with it)
//   uploads   sending the city to the graphics card while it is built
//   draws     the hidden first draws: programs compiled and linked, and
//             what is still to go to the card
//   rest      the rest: the player, the outfit, the menus
// Each in seconds, in bands named by their lower edge, with the city and
// the load's own time band, one event a phase, in one request. A page that
// was hidden for part of its load sends only that (`hidden`): a tab in the
// background loads slowly for its own reasons. A page hidden or closed
// before its first frame counts where it was and how long it had waited
// (kind `wait`), once.
export const phases=['download','stage','city','uploads','draws','rest']
export const spans=['0','2','5','15','40']

export function family(gl){
  if(!gl)return 'none'
  let name=''
  try{
    const info=gl.getExtension('WEBGL_debug_renderer_info')
    name=String(gl.getParameter(info?info.UNMASKED_RENDERER_WEBGL:gl.RENDERER)).toLowerCase()
  }catch{/* A lost context has no name. */}
  for(const [key,test] of [['software',/swiftshader|llvmpipe|softpipe|software|basic render/],['apple',/apple/],
    ['adreno',/adreno/],['mali',/mali|immortalis/],['powervr',/powervr/],['xclipse',/xclipse/],
    ['nvidia',/nvidia|geforce|quadro|tegra/],['amd',/amd|radeon/],['intel',/intel/]])if(test.test(name))return key
  return 'other'
}

// What a page was doing when its graphics context was lost:
//   open    it never had one that lived
//   build   the city was being made
//   draw    the city was made and on its way to the graphics card
//   early   the first `settled` seconds of play, while a streamed city arrives
//   play    later than that
// and whether anyone could see it: hidden, back in sight for less than
// `fresh` seconds, or seen all along.
export const settled=30,fresh=15
// On an iPhone or iPad, which step of the load a lost context failed in, as
// the page looks for an error after each of them (render/fault.js):
//   made      the city was being made (Sunset sends its vertices as it goes)
//   sent 25   its pictures and vertices went to the card, up to a quarter of
//   to 100    the batches, half, three quarters, all
//   baked     the shadows
//   player    the player, after any wait for the scene's download
//   programs  the programs compiled and linked. One that cannot be built is
//             no loss in itself: a loss here is of the browser's own process
//             or of work that ran beside them
//   drawn     everything drawn once, unseen, and the first turn of the view
//   turned    the other turns
//   picture   the first picture at its own size, not looked after
// The load names them as they begin, so they need not run in this order.
// A count beside the one above, which says as ever how far the page had come
// when it heard: with the looks, a loss it once heard of at draw can be heard
// of at build. The two together stay comparable.
export const steps=['made','sent 25','sent 50','sent 75','sent 100','baked','player','programs','drawn','turned','picture']

// On an Android phone or tablet in Manhattan, once more for a loss in play
// that the player saw, in one row:
//   in 5 tile 2 bottom
// the seconds since the first frame; the last thing done on the graphics card
// out of the ordinary; the seconds since the page last had a turn to draw;
// and whether Auto was at its lowest. Each number is its band's lower edge.
//   size  the picture's buffers were made again at another size
//   bake  a shadow map was drawn again
//   tile  a tile of the city was on its way to the card
//   none  none of them within `late` milliseconds before that last turn
// A driver that gives up on one long piece of work leaves the page without a
// turn for as long as it waited; a fault leaves it none to miss.
export const sinces=['0','5','10','20','30'],deeds=['size','bake','tile'],stills=['0','0.5','2'],late=1000
const androids=['adreno','mali','powervr','xclipse']

// Thirty-two bits tell two messages apart in a tally. The text that follows
// is cut to 80 printable characters, with every address reduced to a file
// name and any query or fragment removed.
export function describe(error){
  let text=String(error?.message??error??'unknown')
  text=text.replace(/\b(?:https?|blob|file|data):[^\s'")]+/g,url=>{
    try{return new URL(url).pathname.split('/').pop()||'url'}catch{return 'url'}
  }).replace(/[?#][^\s'")]*/g,'').replace(/[^\x21-\x7e]+/g,' ').trim()||'unknown'
  let hash=0x811c9dc5
  for(let i=0;i<text.length;i++)hash=Math.imul(hash^text.charCodeAt(i),0x01000193)
  return (hash>>>0).toString(16).padStart(8,'0')+' '+text.slice(0,80)
}

// What to say of a program the card would not link, which then draws
// nothing: its material's name, then what the card said of the first of
// its shaders it faulted, or of the program. The renderer asks each program
// once, as it is first used, and tells whoever listens.
export const unlinked=(gl,program,vertex,fragment)=>'Not linked: '+
  (/#define SHADER_NAME (.+)/.exec(gl.getShaderSource(vertex)??'')?.[1]??'unnamed')+': '+
  ([gl.getShaderInfoLog(vertex),gl.getShaderInfoLog(fragment),gl.getProgramInfoLog(program)].find(Boolean)??'')

// Why the browser gave no WebGL 2 context at all, from the reason it states
// with webglcontextcreationerror, in a few fixed words: the reason itself can
// name the graphics card and its driver.
//   blocked   Chrome, for two minutes after a site has lost two contexts
//   disabled  switched off by the user, a policy or the browser
//   driver    Chrome or Firefox found no driver it can use
//   failed    Safari, which says no more than that
//   silent    no reason given
export function refusal(reason){
  const text=String(reason??'').toLowerCase()
  if(!text)return 'silent'
  if(/caused context loss|was blocked/.test(text))return 'blocked'
  if(/disabled|not allowed/.test(text))return 'disabled'
  if(/^could not create a webgl\d? ?context\.?$/.test(text))return 'failed'
  return 'driver'
}

// Stages before the first frame wait in a queue, so a visit that loads
// normally costs two requests: one at the first frame, one at the first
// input. A failure goes out at once, and a page left while loading sends
// what it reached as it is hidden.
// life: the page's note that it is alive, and what the note before it told
// (alive.js). narrow and agent: the screen's short side in CSS pixels and
// the user agent, of which an iPhone or iPad counts a screen and a Safari.
export function tally({send,allowed=()=>true,device='desktop',city=null,now=()=>performance.now(),
  sight=()=>'seen',life=null,narrow=0,agent=''}){
  const reached=new Set(),seen=new Set()
  // The phase the load is in, since when, and the time each has taken; the
  // time before this tally, the page's own script, is download.
  let phase='stage',since=now(),hidden=false,waited=false
  const spent=Object.fromEntries(phases.map(p=>[p,0]))
  spent.download=since
  const urgent=new Set(['frame','input','failed'])
  let gpu='none',queue=[],pending=false
  // Drawn frames of play and the seconds they took, until the rate is sent.
  let frames=0,seconds=0,busy=0,rate=cities.includes(city),start=null,view=null,viewKind='view'
  // What to ask for the bytes the page holds on the graphics card, once
  // there is a renderer.
  let held=null
  // The device's budget as it is counted, once the page has told it, and
  // the corner its card reads a flat field at, once there is a card.
  let means=null,reads=null
  // On an iPhone or iPad (apple), the screen and browser the page counts
  // with, and whether the page before it has been counted with them: once
  // the GPU family and the class are both known, in a request of its own
  // for the same reason as below.
  const which=side(narrow)+' '+safari(agent)
  let apple=false,told=false
  const gone=()=>{
    if(told||!known||!apple||!life?.died||!allowed())return
    told=true
    send({version:1,device,gpu,events:[['gone',life.died.split(' ')[0]+' '+which]]})
  }
  // Whether the GPU family is known.
  let known=false
  // Whether this page's first graphics context was lost as it was made, and
  // a later try gave it one.
  let saved=false
  // Whether the browser has given a lost context back to this page.
  let back=false
  // When the first frame came, and where a lost context was lost.
  let drawn=0,where=null,after=false
  // The step under way on a page that looks after each (null: it does not),
  // the one before and since when: word of a loss can come just after a look.
  let doing=null,done=null,begun=0,short=false
  // The page's last turn to draw, the last long wait between two turns and
  // when it ended, and the last thing done on the card in play.
  let turned=0,gap=0,ended=-Infinity,deed='none',did=-Infinity
  const at=(step,more='')=>{if(cities.includes(city)&&allowed())send({version:1,device,gpu,events:[['loss','at '+step+' '+city+more]]})}
  // In a request of its own, so a Worker that does not know it refuses
  // nothing else.
  const save=detail=>{if(allowed())send({version:1,device,gpu,events:[['lost','saved '+detail]]})}
  function flush(){
    pending=false
    const events=queue
    queue=[]
    if(events.length&&allowed())send({version:1,device,gpu,events})
  }
  function add(kind,detail,soon){
    // A request holds at most six events. A full queue goes out first.
    if(queue.length>=6)flush()
    queue.push([kind,detail])
    if(soon&&!pending){
      pending=true
      queueMicrotask(flush)
    }
  }
  return {
    // The GPU family is known once the renderer exists.
    gpu(gl){
      gpu=family(gl)
      reads=corner(gl)
      // The page before this one in the tab, ended by the browser: in a
      // request of its own, as above.
      if(!known&&life?.died&&allowed())send({version:1,device,gpu,events:[['died',life.died]]})
      known=true
      gone()
    },
    stage(name){
      if(reached.has(name)||!stages.includes(name))return
      reached.add(name)
      if(name==='failed')life?.end()
      else life?.stage(name)
      add('stage',name,urgent.has(name))
      if(name==='frame'){
        drawn=now()
        const seconds=drawn/1000
        const band=times.find(limit=>seconds<Number(limit))??'more'
        add('time',band,true)
        spent[phase]+=drawn-since
        if(cities.includes(city)&&allowed())send({version:1,device,gpu,events:hidden?[['took',city+' '+band+' hidden']]:
          phases.map(p=>['took',city+' '+band+' '+p+' '+spans.findLast(edge=>spent[p]/1000>=Number(edge))])})
        // In a request of its own, for the same reason.
        if(means&&cities.includes(city)&&allowed())send({version:1,device,gpu,events:[['budget',city+' '+means()]]})
        // An iPhone or iPad, with its screen and browser: the same way.
        if(apple&&cities.includes(city)&&allowed())send({version:1,device,gpu,events:[['drew',city+' '+which]]})
        if(reads&&cities.includes(city)&&allowed())send({version:1,device,gpu,events:[['corner',city+' '+reads+(apple?' '+safari(agent):'')]]})
        if(saved)save('drawn')
        if(after&&cities.includes(city)&&allowed())send({version:1,device,gpu,events:[['loss',city+' returned']]})
      }
    },
    // Which try gave the page its graphics context (render/open.js). The
    // first is the rule and is not counted. A page that a later one saved
    // counts here, and again at its first frame; one that none saved counts
    // under lost and failed, as the player saw it.
    opened(tried){
      if(saved||!(tried>1))return
      saved=true
      save(tried)
    },
    // A lost context, and in a request of its own, for the same reason as
    // above, where the page was, its city and whether it was in sight. Once
    // more if this tab had lost one `before` this page, so that one player
    // trying again and again can be told from many; and once more if the
    // page was one a later try had saved.
    // bottom: whether Auto was at its lowest.
    lost(before=false,bottom=false){
      const playing=reached.has('frame'),sighted=sight()
      add('lost',playing?'play':'load',true)
      if(where||!cities.includes(city))return
      where=playing?now()-drawn<settled*1000?'early':'play':gpu==='none'?'open':reached.has('world')?'draw':'build'
      if(allowed())send({version:1,device,gpu,events:[['loss',where+' '+city+' '+sighted]]})
      if(before&&allowed())send({version:1,device,gpu,events:[['loss',where+' '+city+' again']]})
      if(saved)save('lost')
      if(doing&&!playing)at(done&&now()-begun<50?done:doing)
      if(!playing||sighted!=='seen'||city!=='manhattan'||device==='desktop'||!androids.includes(gpu)||!allowed())return
      // Word of a loss can come just after the turn that ended the wait for it.
      const band=(edges,ms)=>edges.findLast(edge=>ms>=Number(edge)*1000)??'0',
        turn=Math.max(turned,drawn),just=now()-ended<500,last=just?ended-gap:turn,still=Math.max(just?gap:0,now()-turn)
      send({version:1,device,gpu,events:[['loss',['in',band(sinces,now()-drawn),did>drawn&&last-did<late?deed:'none',
        band(stills,still),bottom?'bottom':'above'].join(' ')]]})
    },
    // The page has a turn to draw.
    turn(){
      const t=now(),wait=t-Math.max(turned,drawn)
      if(wait>=500){
        gap=wait
        ended=t
      }
      turned=t
    },
    // One of the page's heavy acts is about to begin (alive.js, acts): it
    // goes in the page's note that it is alive, at once.
    act(name){life?.act?.(name)},
    // One of deeds is about to be done.
    did(name){
      if(!deeds.includes(name))return
      deed=name
      did=now()
    },
    // On a page that looks for an error after each step: it looks now, and
    // what it hears is of the step under way, however short that was.
    look(){done=null},
    // The next step begins.
    begin(step){
      if(!steps.includes(step))return
      done=doing
      doing=step
      begun=now()
    },
    // The card said it had no memory left, lost or not: once a page.
    memory(){
      if(short||!doing)return
      short=true
      at(doing,' memory')
    },
    // This page was opened right after a loss, by itself or by the button:
    // it counts at its first frame, as a player back in the game.
    returned(){after=true},
    // The load moves on to a phase (one of phases); returns the one it
    // leaves, to come back to.
    phase(name){
      const was=phase
      if(!phases.includes(name)||reached.has('frame')||name===phase)return was
      const t=now()
      spent[phase]+=t-since
      phase=name
      since=t
      return was
    },
    // The page is hidden, or was before this tally began: while loading,
    // counted once with where it was and how long it had waited.
    hid(){
      if(reached.has('frame'))return
      hidden=true
      if(waited||!cities.includes(city))return
      waited=true
      const band=times.find(limit=>now()/1000<Number(limit))??'more'
      if(allowed())send({version:1,device,gpu,events:[['wait',city+' '+phase+' '+band]]})
    },
    // The browser gave the lost context back: once a page, as a browser
    // that loses it again at once can give it back hundreds of times a
    // second.
    restored(){
      if(!where||back||!allowed())return
      back=true
      send({version:1,device,gpu,events:[['loss',where+' '+city+' restored']]})
    },
    // read: the bytes the page holds on the graphics card (render/held.js).
    // Their band is sent with the rate, in a request of its own for the
    // same reason, and kept in the note that the page is alive.
    holds(read){
      if(typeof read!=='function')return
      held=read
      life?.holds?.(read)
    },
    // The device's budget (budget.js), once its card is known. Counted
    // once, at the first frame, with what reached() then says of the city:
    // one of fills, or nothing where no city is streamed. apple: an
    // iPhone or iPad.
    budget(given,{apple:touch=false,reached=null}={}){
      if(!(given?.bytes>=0))return
      const band=given.asked?null:budgets.findLast(edge=>given.bytes>=Number(edge)*MB)
      means=()=>{
        if(!band)return 'asked'
        let far=null
        try{far=reached?.()}catch{/* Not told. */}
        return band+' '+(fills.includes(far)?far:'all')
      }
      apple=!!touch
      gone()
    },
    // How Auto started, if it chose: sent with the rate, in a request of
    // its own after it, as the rate and that start together.
    started(how){if(starts.includes(how))start=how},
    // {ms, fixed} from probe.js, or null; at: 'bottom' where it was taken
    // at Auto's last level and lowest scale, sent as the kind `floor`.
    probe(how,at='start'){
      if(!how||!(how.ms>=0)||city!=='manhattan')return
      const share=typeof how.fixed==='number'&&how.fixed>=0&&how.fixed<=1?fixeds.findLast(edge=>how.fixed*100>=Number(edge)):'cut'
      const cpu=typeof how.cpu==='number'&&how.cpu>=0&&how.cpu<=1?fixeds.findLast(edge=>how.cpu*100>=Number(edge)):null
      if(!cpu)return
      view=views.findLast(edge=>how.ms>=Number(edge))+' '+share+' '+cpu
      viewKind=at==='bottom'?'floor':'view'
    },
    // Once per drawn frame of play: the seconds since the last one. A gap
    // of a second or more is a pause or a hidden page, not a frame. After
    // `rated` seconds of play the average rate goes out once, in a request
    // of its own, so a Worker that does not know it refuses nothing else.
    // ms: the main thread's time in the frame callback that drew it.
    played(span,ms=0){
      if(!rate||!(span>0&&span<1))return
      frames++
      seconds+=span
      busy+=ms>0&&ms<1000?ms:0
      if(seconds<rated)return
      rate=false
      const fps=frames/seconds
      const band=rates.findLast(edge=>fps>=Number(edge))
      if(!allowed())return
      send({version:1,device,gpu,events:[['rate',city+' '+band]]})
      if(start)send({version:1,device,gpu,events:[['start',city+' '+start+' '+band]]})
      if(view)send({version:1,device,gpu,events:[[viewKind,view+' '+band]]})
      // With the rate again, the main thread's average time per frame.
      const own=busies.findLast(edge=>busy/frames>=Number(edge))
      send({version:1,device,gpu,events:[['busy',city+' '+band+' '+own]]})
      // And what the page holds on the card by now.
      let size=null
      try{size=bandOf(held?.())}catch{/* Not told. */}
      if(size)send({version:1,device,gpu,events:[['held',city+' '+size]]})
    },
    error(error){
      const detail=describe(error)
      if(seen.has(detail)||seen.size>=4)return
      seen.add(detail)
      add('error',detail,true)
    },
    flush
  }
}

export function vitals(){
  const current=!!__PLAY_ORIGIN__&&location.origin===__PLAY_ORIGIN__
  const coarse=matchMedia('(pointer:coarse)').matches
  let shown=-Infinity
  let store=null
  try{store=sessionStorage}catch{/* Storage can be refused. */}
  const note=store?life({store,city:mapName,cities,release:__RELEASE__}):null
  if(note)setInterval(note.beat,beat)
  const report=tally({
    life:note,
    sight:()=>document.hidden?'hidden':performance.now()-shown<fresh*1000?'back':'seen',
    device:!coarse?'desktop':Math.min(screen.width,screen.height)<600?'phone':'tablet',city:mapName,
    narrow:Math.min(screen.width,screen.height),agent:navigator.userAgent,
    allowed:()=>current&&!navigator.webdriver,
    send(data){
      fetch('/vitals',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify(data),keepalive:true,credentials:'omit',referrerPolicy:'origin'})
        .catch(()=>{})
    }
  })
  // What the page before this one came to (alive.js), for the page to hold
  // less after it (island/spare.js).
  report.ended=note?.ended??0
  addEventListener('error',e=>report.error(e.error??e.message))
  addEventListener('unhandledrejection',e=>report.error(e.reason))
  addEventListener('pagehide',()=>{note?.hid();report.hid();report.flush()})
  addEventListener('pageshow',()=>{if(!document.hidden)note?.seen()})
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden){note?.hid();report.hid();report.flush()}
    else{
      note?.seen()
      shown=performance.now()
    }
  })
  // Hidden before this script ran: opened in a background tab, or put there.
  let before=[]
  try{before=performance.getEntriesByType('visibility-state')}catch{/* Not every browser keeps them. */}
  if(document.visibilityState!=='visible'||before.some(e=>e.name==='hidden'))report.hid()
  if(document.visibilityState!=='visible')note?.hid()
  return report
}
