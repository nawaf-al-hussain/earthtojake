// Courses players make, and the links that carry them. The game loads this
// the first time the maker is opened or a link to a course arrives, and
// never before. It runs one of these at a time:
//   build: the maker, which draws the frames itself while the game waits;
//   wait:  on the way to a course's start, while the city there arrives;
//   run:   a course raced in place of the city's, by the game's own race,
//          as a test run of the maker's (`try`) or from a link (`link`);
//   card:  its finish, over a still frame.
// A course lives in its link, the layout on the bench and the best times in
// this browser, until its maker publishes it to the list (net.js), which
// they may once they have finished a test run of it: that run goes up with
// it as the first time on its board. Published, it races for that board,
// as the city's course does, with the same results card, and is not edited
// again; the bench is cleared for the next.
import { maker } from './maker.js'
import { raceOf } from './course.js'
import { encode, decode, fragment, nameOf, FEET } from './code.js'
import { edgesOf, world, TILE } from './place.js'
import { refuse } from './fit.js'
import { finishCard, publishCard, toast } from './card.js'
import { publish, ticket, list, routeOf, ID } from './net.js'
import { createRoutes } from '../routes.js'
import { course as chosen } from '../routes/chosen.js'
import { leaderboard, player, named } from '../routes/board.js'
import { time } from '../routes/hud.js'
import { link } from '../routes/share.js'
import { mapName, cityName } from '../../map.js'

const BENCH = 'swing-course-bench-', PUBLISHED = 'swing-course-published'
// How many published courses this browser remembers.
const REMEMBER = 60
// How long to wait at most for the city round a start to arrive, in seconds.
const PATIENCE = 14
// A test run's ticket lasts two hours on the server: one nearly that old is
// passed over for a fresher run, in milliseconds.
const LIFE = 6600000

function read(key) {
  try { return JSON.parse(localStorage.getItem(key)) } catch { return null }
}
function write(key,value) {
  try { localStorage.setItem(key,JSON.stringify(value)) } catch { /* This page only. */ }
}

// `host`: {ctx, game, bell(index,last), leave(all), resume(), home(),
// board(use), finish(result), track(race,key), heard(news), input()}: the
// game's own, a chime for an orb passed, a way to end the city's race, back
// to play with the clocks set right, back to the city's own course from its
// start, the results card and leaderboard to give a published course's
// board ({board, title}, or none for the city's), that card for its finish,
// the attempts at it, recorded as the city's are, and how the player plays
// ('keyboard', 'touch' or 'gamepad').
export function courses(host) {
  const {ctx,game} = host
  const note = toast()
  let mode = null, kind = null, race = null, made = null, cardAt = 0
  let bench = null, wait = null, tested = false, listed = null
  // `trial`: the test run under way, {code, at, ticket (a promise)}.
  // `asked`: the course Publish was pressed for, {code, from ('build' or
  // 'card'), result}. `done`: the bench's course is published.
  let trial = null, asked = null, done = false

  // The courses this browser has published, by name: {id, name}.
  const published = () => read(PUBLISHED) ?? {}
  function own(code,course) {
    const all = Object.entries({...published(),[nameOf(code)]:course})
    write(PUBLISHED,Object.fromEntries(all.slice(-REMEMBER)))
  }
  // A published course's link names it too, so its runs go on its board.
  const address = (code,id) => link+'#c='+code+(id ? '&p='+id : '')

  // The bench's best finished test run of each layout, kept with it:
  // {code, time, splits, token, at, input, physics}. Publish asks for one of
  // exactly the course on the bench.
  const bested = () => read(BENCH+mapName)?.cleared ?? null
  const clearedFor = code => code && bested()?.code === code ? bested() : null
  const fresh = run => !!run?.token && Date.now()-run.at < LIFE
  let saving = null
  async function cleared(result) {
    const t = trial
    if (!t || t.code !== made?.code) return
    const token = await t.ticket
    const run = {code:t.code,time:result.time,splits:result.splits.slice(),token,at:t.at,
      input:host.input?.() ?? 'keyboard',physics:chosen.physics}
    const kept = clearedFor(t.code), rank = r => fresh(r) ? 0 : 1
    if (!kept || rank(run) < rank(kept) || rank(run) === rank(kept) && run.time < kept.time)
      write(BENCH+mapName,{...read(BENCH+mapName),cleared:run})
    bench?.refresh()
  }

  const card = finishCard({
    retry:()=>retry(),
    edit:()=>make(true),
    publish:()=>ask(made.code,'card'),
    own:()=>make(false),
    roam:()=>leave()
  })
  const publishing = publishCard({
    // Closed before publishing: back to where Publish was pressed.
    back() {
      publishing.hide()
      const from = asked
      asked = null
      if (from?.from === 'card' && mode === 'card') card.show(from.result,{own:true,where:cityName()})
      else if (mode === 'build') bench?.refresh()
    },
    // Publish needs the player's name on the boards: one given here, the
    // first time, is kept as theirs, as a first run's would be.
    author:()=>player()?.name ?? '',
    async publish(name,author) {
      const code = asked?.code, run = clearedFor(code)
      if (!run) return {error:'run'}
      if (!run.token) return {error:'offline',reason:'ticket'}
      const id = player()?.id ?? crypto.randomUUID()
      const reply = await publish({id,author,name,code,
        run:{token:run.token,splits:run.splits,input:run.input,physics:run.physics}})
      // A run the server turned away is tried again before publishing.
      if (reply.error === 'run') {
        write(BENCH+mapName,{...read(BENCH+mapName),cleared:null})
        bench?.refresh()
      }
      if (!reply.course) return reply
      if (!player()) named(author,id)
      // The same course another browser published first is raced from
      // here, and is not this one's own.
      const theirs = reply.existing && !reply.mine
      if (!theirs) own(code,{id:reply.course.id,name:reply.course.name})
      // The bench is cleared for the next course.
      if (asked.from && read(BENCH+mapName)?.start && encodeOf(read(BENCH+mapName)) === code) {
        try { localStorage.removeItem(BENCH+mapName) } catch {}
        done = true
      }
      asked = {...asked,course:reply.course}
      return {...reply,theirs,time:reply.existing ? null : time(run.time),link:address(code,reply.course.id)}
    },
    play() {
      const course = asked?.course, code = asked?.code
      publishing.hide()
      asked = null
      if (!course) return home()
      away()
      choose({id:course.id,name:course.name,code})
    },
    home:()=>home()
  })
  const encodeOf = kept => encode({city:mapName,start:kept.start,orbs:kept.orbs ?? []})

  function open() {
    if (done) {
      bench?.dispose()
      bench = null
      done = false
    }
    bench ??= maker({ctx,game,city:mapName,
      saved:saved(),
      keep:b=>write(BENCH+mapName,{start:b.start,orbs:b.orbs,orb:true,cleared:bested()}),
      cleared:m=>!!clearedFor(encode(m)),
      test:m=>test(m),
      share:m=>ask(encode(m),'build'),
      exit:()=>exit()})
    return bench
  }
  // The layout last left on the bench in this city, as a link would carry
  // it, so nothing stored can hold more than a link may.
  // One kept before the start was an orb has the feet of a player standing
  // there: its orb goes round them.
  function saved() {
    const kept = read(BENCH+mapName)
    if (!kept?.start) return null
    if (!kept.orb) kept.start = {...kept.start,y:kept.start.y+FEET}
    if (!kept.orbs?.length) return {start:kept.start,orbs:[]}
    const back = decode(encode({city:mapName,start:kept.start,orbs:kept.orbs}) ?? '')
    return back ? {start:back.start,orbs:back.orbs} : null
  }

  // The maker, from the pause menu or a finish card. `resume`: back from a
  // test run, to the eye where it was.
  function make(resume = false) {
    const from = kind
    if (mode === 'build') return
    if (mode === 'run' || mode === 'card' || mode === 'wait') end()
    if (from === 'link') forget()
    host.leave(false)
    open().open(resume && tested && !done)
    mode = 'build'
    menu()
  }
  // Out of the maker or a course, the bench put away for the next if its
  // course went up.
  function away() {
    publishing.hide()
    if (mode === 'build') bench.close()
    if (mode === 'run' || mode === 'card' || mode === 'wait') end()
    if (done) {
      bench?.dispose()
      bench = null
      done = false
    }
    tested = false
    mode = null
    menu()
  }
  // Back to the city's own course, from its start, out of whatever was on.
  function home() {
    asked = null
    away()
    forget()
    host.home()
  }
  function exit() {
    bench.close()
    mode = null
    tested = false
    // The player is where they were; in a streamed city, the ground under
    // them may have gone while the eye was away.
    arrive(game.motor.position,()=>{
      mode = null
      menu()
      host.resume()
    })
  }

  // A run of the course on the bench, from its start.
  function test(m) {
    const code = encode(m)
    if (!code) return
    bench.close()
    tested = true
    begin(decode(code),'try')
  }
  // Publish, from the maker or a test run's finish, for a course finished
  // in a test run: its card, over either.
  async function ask(code,from) {
    const result = from === 'card' ? race?.result : null
    await saving
    if (!code || !clearedFor(code) || asked) return
    asked = {code,from,result}
    card.hide()
    publishing.show({time:time(clearedFor(code).time)})
  }

  // A course from the address, `#c=...`, and `&p=<id>` for a published one.
  function arrived(hash) {
    const course = decode(fragment(hash))
    const id = /[#&]p=([^&]*)/.exec(hash)?.[1]
    const listing = ID.test(id ?? '') ? {id,name:published()[nameOf(course?.code ?? '')]?.name} : null
    // A published course's name, for the course list's pill, from the list.
    if (listing && !listing.name) list().then(got=>{
      const found = got.courses?.find(c=>c.id === listing.id)
      if (found && listed === listing) listing.name = found.name
    })
    return go(course,listing)
  }
  // A course from the list: {id, name, code}. Its address is the link to
  // it, as if it had come from one.
  function choose(entry) {
    const course = decode(entry.code)
    if (mode === 'build' || mode === 'card') away()
    if (!go(course,{id:entry.id,name:entry.name})) return false
    history.replaceState(history.state,'',location.pathname+location.search+'#c='+entry.code+'&p='+entry.id)
    return true
  }
  function go(course,listing) {
    const why = refuse(course,mapName,edgesOf(ctx))
    if (why) {
      forget()
      note.show(why === 'broken' ? 'That course link is broken.' : 'That course does not fit this city.',5000)
      return false
    }
    begin(course,'link',listing)
    return true
  }
  // The link is done with: the address goes back to the game's own.
  function forget() {
    if (/^#c=/.test(location.hash)) history.replaceState(history.state,'',location.pathname+location.search)
  }

  // `listing`: {id, name} for a published course, raced for its board.
  function begin(course,how,listing = null) {
    made = course
    kind = how
    listed = listing
    host.board(listing ? {board:leaderboard({version:routeOf(listing.id),physics:chosen.physics}),
      title:()=>listing.name || 'Player course'} : null)
    if (race) { game.course(null); race.dispose() }
    race = createRoutes(ctx,raceOf(course,chosen,how === 'try' ? {label:'Test run',titled:false}
      : {label:'Course',named:()=>listing?.name}))
    host.track(listing ? race : null,listing ? routeOf(listing.id) : null)
    host.leave(true)
    // The city's race steps aside now, and its panel with it, even while
    // the city round the start is on its way.
    game.course(race)
    arrive(course.start,spawn)
  }
  // In the start orb, facing the first orb, the clock waiting for the
  // middle of the body to leave it: standing, where the orb's middle is a
  // standing body's, else falling from there.
  let here = null
  function spawn() {
    // Each test run asks for a ticket as it begins, in case it is the one
    // that goes up with the course.
    if (kind === 'try') trial = {code:made.code,at:Date.now(),ticket:ticket(made.code)}
    const s = made.start, first = made.orbs[0]
    const x = first.x-s.x, y = first.y-s.y, z = first.z-s.z
    const yaw = Math.atan2(-x,-z), pitch = Math.max(.12,Math.min(.85,Math.atan2(-y,Math.hypot(x,z))+.32))
    here ??= world(ctx,game.motor)
    const floor = here.under(s.x,s.y,s.z)
    const stand = !!floor && !floor.water && s.y-floor.y <= FEET+.6
    card.hide()
    game.reset({position:[s.x,stand ? floor.y+.02 : s.y-FEET,s.z],heading:Math.PI+yaw,view:{yaw,pitch,zoom:6.1},
      start:game.t})
    mode = 'run'
    cardAt = 0
    menu()
    host.resume()
  }
  // R, Restart or Retry during a course: its start again.
  function retry() {
    if (mode !== 'run' && mode !== 'card') return false
    const p = game.motor.position, s = made.start
    if (Math.hypot(p.x-s.x,p.z-s.z) < 500) spawn()
    else arrive(s,spawn)
    return true
  }
  // Out of the course, into free roam where the player is.
  function leave() {
    if (mode !== 'run' && mode !== 'card') return
    end()
    forget()
    mode = null
    menu()
    host.resume()
  }
  function end() {
    card.hide()
    trial = null
    game.course(null)
    race?.dispose()
    race = null
    kind = null
    wait = null
    listed = null
    host.board(null)
    host.track(null,null)
  }

  // In a streamed city, hold on the way to a point until the ground round
  // it has arrived (or a while has passed), drawing the city from above it.
  function arrive(p,then) {
    if (!ctx.island) return then()
    wait = {x:p.x,y:p.y,z:p.z,then,t:0,calm:0}
    mode = 'wait'
    note.show('Loading the course…',0)
  }
  function ready(p) {
    const r = 180
    for (const tile of ctx.island.tiles.values()) {
      const x0 = tile.i*TILE, z0 = tile.j*TILE
      const near = Math.max(x0-p.x,0,p.x-x0-TILE) < r && Math.max(z0-p.z,0,p.z-z0-TILE) < r
      if (near && tile.state !== 'shown' && tile.state !== 'solid') return false
    }
    return true
  }
  function waiting(dt) {
    const w = wait, cam = ctx.camera
    w.t += dt
    cam.position.set(w.x+30,w.y+25,w.z+30)
    cam.lookAt(w.x,w.y,w.z)
    ctx.render(game.t+w.t,dt,cam.position.clone().set(w.x,w.y,w.z),game.actor)
    w.calm = w.t > .25 && ready(w) ? w.calm+1 : 0
    if (w.calm > 4 || w.t > PATIENCE) {
      wait = null
      note.hide()
      ctx.cut?.()
      w.then()
    }
  }

  // The pause menu's entry says what it does now: back to the builder during
  // a test run, else the Course Builder; from a linked course, the way out; and on a
  // course this browser published, its page again.
  function menu() {
    const entry = document.querySelector('.ink-controls [data-do="maker"]')
    const out = document.querySelector('.ink-controls [data-do="leaveCourse"]')
    const page = document.querySelector('.ink-controls [data-do="ownCourse"]')
    if (entry) entry.querySelector('span').textContent = kind === 'try' ? 'Back to builder' : 'Course Builder'
    if (out) out.hidden = kind !== 'link'
    if (page) page.hidden = !mine()
  }
  // The published course raced now, when this browser published it.
  function mine() {
    if (kind !== 'link' || !listed) return null
    const known = published()[nameOf(made.code)]
    return known?.id === listed.id ? known : null
  }

  return {
    make,
    arrived,
    choose,
    leave,
    retry,
    // Out of the maker or a course, for the city's own (main.js resets).
    home() { asked = null; away(); forget() },
    // From the pause card, on a course this browser published: its page.
    page() {
      const known = mine()
      if (!known) return
      asked = {code:made.code,from:null,course:{id:known.id,name:known.name}}
      publishing.show({published:{course:known,link:address(made.code,known.id)}})
    },
    // The course raced now, for the course list: {code, id}, or, in the
    // maker, {code:null, id:null}; null on the city's own.
    get current() {
      if (mode === 'build') return {code:null,id:null}
      return mode === 'run' || mode === 'card' || mode === 'wait' ? {code:made.code,id:listed?.id ?? null} : null
    },
    // The course's name for the list's pill: a published one's, else Custom
    // while one is made or tried; null on the city's own.
    get title() {
      if (mode === 'build') return 'Custom'
      if (mode !== 'run' && mode !== 'card' && mode !== 'wait') return null
      return listed?.name || 'Custom'
    },
    // A published course's run finished, its results card up.
    get finished() { return mode === 'run' && !!listed && !!race?.finished },
    // Free roam from that card: out of the course, where the player is.
    roam() {
      if (mode !== 'run' || !listed || !race?.finished) return
      end()
      forget()
      mode = null
      menu()
    },
    // Each frame the game would step: whether this holds the frame instead.
    get holds() { return mode === 'build' || mode === 'wait' || mode === 'card' },
    get racing() { return mode === 'run' },
    // Whether its clock is running.
    get running() { return mode === 'run' && race?.state === 'run' },
    // `again`: the picture is to be drawn again, held still (a new size).
    frame(dt,again) {
      if (mode === 'build') bench.frame(dt)
      else if (mode === 'wait') waiting(dt)
      else if (again) game.render(0,false)
    },
    // After the game's steps: what the course's race has said.
    heard() {
      if (mode !== 'run' || !race) return
      for (let news; (news = race.poll());) {
        host.heard(news)
        if (news.type === 'pass') host.bell(news.index,news.last)
        else if (news.type === 'finish') cardAt = game.t+.2
      }
      if (cardAt && game.t >= cardAt && race.finished) {
        cardAt = 0
        // A published course's finish goes on its board from the city's own
        // results card; any other's has the card of its own, and a test
        // run's finish is kept for Publish.
        if (listed) return host.finish(race.result)
        mode = 'card'
        if (kind === 'try') saving = cleared(race.result)
        card.show(race.result,{own:kind === 'try',where:cityName()})
      }
    }
  }
}
