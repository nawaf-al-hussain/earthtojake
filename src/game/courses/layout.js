// The course on the maker's bench: first its start, an orb like the rest,
// then its orbs in the order a run takes them. Each is added at the end and
// only the last can be taken away: the last orb, or with none left the
// start. Plain numbers, with no city and no drawing, so it can be tested
// alone. Points are kept to the decimetre, as the link holds them (code.js),
// so what is shared is what was placed.
import { MOST, SPACING, RADIUS } from './code.js'
import { MARGIN } from './course.js'

// What a link's start keeps from every orb: an orb's reach, its radius and
// the grace a pass is given, so the player never appears already inside
// one. The maker keeps the start as far from the orbs as they keep from
// each other (SPACING); a link made before the start was an orb, its start
// on the ground, may be nearer, and still races.
export const CLEAR = RADIUS+MARGIN

const tenth = n => Math.round(n*10)/10 || 0
// A point as the bench and the link keep it.
export const settle = p => ({x:tenth(p.x),y:tenth(p.y),z:tenth(p.z)})
const apart = (a,b) => Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)

// The orb nearest a point within the spacing, or -1.
export function crowding(orbs,point) {
  let found = -1, best = SPACING
  orbs.forEach((orb,i)=>{
    const d = apart(orb,point)
    if (d < best) { best = d; found = i }
  })
  return found
}

// `start`: where the course starts, or none yet. Every change calls
// `changed()`.
export function layout({start = null,orbs = []} = {},changed = ()=>{}) {
  const state = {start:start ? settle(start) : null,orbs:start ? orbs.slice(0,MOST).map(settle) : []}

  // Why a point cannot take the next orb, the start first, or null. The
  // world's own reasons (the city's edges, its buildings, the street) are
  // the maker's to add (place.js).
  function refuse(point) {
    if (!state.start) return null
    if (state.orbs.length >= MOST) return {why:'full'}
    const near = crowding(state.orbs,point)
    if (near >= 0) return {why:'near',orb:near}
    if (apart(point,state.start) < SPACING) return {why:'start'}
    return null
  }

  return {
    get start() { return state.start },
    get orbs() { return state.orbs },
    get count() { return state.orbs.length },
    get full() { return state.orbs.length >= MOST },
    refuse,
    // The start, where there is none yet. Whether it was set.
    begin(point) {
      if (state.start) return false
      state.start = settle(point)
      changed()
      return true
    },
    // The next orb, at the end. Its index, or -1.
    add(point) {
      const p = settle(point)
      if (!state.start || refuse(p)) return -1
      state.orbs.push(p)
      changed()
      return state.orbs.length-1
    },
    // The last orb taken away, or with none the start: 'orb', 'start', or
    // null with nothing to take.
    drop() {
      if (state.orbs.length) {
        state.orbs.pop()
        changed()
        return 'orb'
      }
      if (!state.start) return null
      state.start = null
      changed()
      return 'start'
    },
    // Back to nothing: no start and no orbs. Whether there was anything.
    clear() {
      if (!state.start && !state.orbs.length) return false
      state.start = null
      state.orbs = []
      changed()
      return true
    }
  }
}
