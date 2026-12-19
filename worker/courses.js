// The courses the Worker keeps boards for, one for each city, by course key
// and by city name: the game's own course modules, so a new key there is a
// new key here. Each keeps its own rows under its key, in the same tables.
// A course a player published (community.js) keeps a board too, under its
// own key, `c-` and its id, read from the database when it is asked for.
import * as loop from '../src/game/routes/course.js'
import * as island from '../src/game/routes/manhattan.js'
import {decode} from '../src/game/courses/code.js'
import {floors} from '../src/game/courses/course.js'
import {idOf} from '../src/game/courses/net.js'

export {loop}
export const courses=new Map([[loop.version,loop],[island.version,island]])
export const cities=new Map([['sunset',loop],['manhattan',island]])
export const cityOf=course=>[...cities].find(([,c])=>c===course)?.[0]
// The key to answer a request for an unknown one with: the newer key of the
// same course when there is one (a page older than the Worker, which then
// offers a reload), else the summit loop's, as before there were two.
const family=route=>String(route).replace(/-\d.*$/,'')
export const kin=route=>[...courses.keys()].find(k=>family(k)===family(route))??loop.version

// The course behind a board's key, or null: a city's, at once, or a
// published course still on show, as its stored link reads (code.js), with
// floors on its runs made as the cities' are (courses/course.js). A database
// without the table has none.
//
// With `now` (the Worker's own requests), a published course found is kept
// in this instance's memory for `remembered` milliseconds, so the boards,
// tickets and attempts of a busy course read it once in that time. A course
// hidden or deleted meanwhile is still found for at most that long; one not
// found is asked for again each time.
export const remembered=30000
const found=new WeakMap
export async function courseOf(db,route,now){
  if(courses.has(route))return courses.get(route)
  const id=idOf(typeof route==='string'?route:'')
  if(!id||!db)return null
  const kept=Number.isFinite(now)?found.get(db)?.get(route):null
  if(kept&&now>=kept.at&&now-kept.at<remembered)return kept.course
  const row=await db.prepare('SELECT code,name FROM community_courses WHERE id=? AND hidden=0 AND deleted=0').bind(id).first().catch(()=>null)
  const made=row&&decode(row.code)
  const course=made?{version:route,title:row.name,city:made.city,made:id,...floors(made)}:null
  if(course&&Number.isFinite(now)){
    if(!found.has(db))found.set(db,new Map)
    const map=found.get(db)
    // A bounded memory: the oldest goes first.
    if(map.size>=500)map.delete(map.keys().next().value)
    map.delete(route)
    map.set(route,{course,at:now})
  }
  return course
}
