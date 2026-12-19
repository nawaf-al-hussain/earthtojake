// The game's side of community courses (worker/community.js): the list,
// putting a course on it and taking it down. A published course keeps its own board
// under its key, as the cities' courses do (routes/board.js), and goes up
// with its maker's own run through it as that board's first time. Nothing
// is sent until a player opens the list, tries a course of their own or
// presses Publish.

// A course's name: the board's checks (routes/names.js), with room for this
// many letters. One browser publishes at most DAILY courses a day, which is
// there to stop floods, not players; the list shows at most SHOWN.
export const NAME = 24, DAILY = 50, SHOWN = 50
// A published course's board key, and its id in a link (#c=...&p=<id>).
export const ID = /^[0-9a-z]{8}$/
export const routeOf = id => 'c-'+id
export const idOf = route => /^c-([0-9a-z]{8})$/.exec(route ?? '')?.[1] ?? null

async function call(path,body) {
  const control = new AbortController()
  const timer = setTimeout(()=>control.abort(),15000)
  try {
    const response = await fetch(path,{
      ...(body ? {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)} : {}),
      credentials:'omit',referrerPolicy:'origin',signal:control.signal})
    const data = response.status === 204 ? null : await response.json().catch(()=>null)
    return {status:response.status,data}
  } catch {
    return {status:0,data:null}
  } finally {
    clearTimeout(timer)
  }
}

// The list: {mains:[{city,route,title,finished}], courses:[{id,name,author,
// city,orbs,finished,code,at}]}, or {error}: 'none' for a site with no
// database, 'offline' for one out of reach.
export async function list() {
  const {status,data} = await call('/courses/list')
  if (status === 200 && Array.isArray(data?.courses) && Array.isArray(data?.mains)) return data
  return {error:status === 204 ? 'none' : 'offline'}
}

// A ticket for a test run of a course not yet published, asked for as the
// run begins: the run goes up with the course on it. Resolves to the
// ticket, or null when the server is out of reach or keeps no boards.
export async function ticket(code) {
  const {status,data} = await call('/race/start',{v:1,code})
  return status === 200 && typeof data?.token === 'string' ? data.token : null
}

// Put a course on the list. `id`: this browser's, as the board knows it;
// `author`: its name on the board; `run`: its maker's finished test run,
// {token, splits, input, physics}. Resolves to {course, time} (the course
// already on the list, with `existing`, when another browser put the same
// one there first) or {error, reason}: 'run' for a run the server would
// not take, which a fresh test run puts right.
export async function publish({id,author,name,code,run}) {
  const {status,data} = await call('/courses/publish',{v:1,id,author,name,code,run})
  if (status === 200 && data?.course) return data
  if (status === 204) return {error:'none'}
  return {error:data?.error ?? (status === 429 ? 'busy' : 'offline'),reason:data?.reason}
}
