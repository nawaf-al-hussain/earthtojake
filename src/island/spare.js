// What the streamed city may hold on the card, and what it lets go first.
//
// Each ring round the player asks for its part of the city within one
// distance and lets it go past a longer one (index.js): tiles, their mid
// and fine layers, the far blocks in full. Between the two a part is spare:
// out of sight or thinned out to nothing, kept so that a player who turns
// back finds it there. How much that is depends on where the player has
// been, not on the device: after a swing through Midtown the spare parts are
// more than all that is asked for, some hundreds of megabytes.
//
// So the spare parts are a cache with a size. While the city holds no more
// than its room, every part lingers as far as it always has. Over it, spare
// parts go until the city fits or none is left: first those that cannot be
// seen where they are (a tile's mid and fine layers, whose materials end
// short of the distance they are asked for at), then those that can (a
// tile: it is drawn as it would be to a player coming the other way, who
// has not had it yet). Of each kind the one farthest through its linger
// goes first. Nothing that is asked for is ever let go for room. (A far
// region lingers in full outline too, but holds no more for it: its boxes
// are let go while it does.)

// A part this few metres past the distance it is asked for at is never let
// go for room: a player stepping back and forth across a ring's edge would
// have it built and sent again each time.
export const KEEP = 40

// How far a part is through its linger, 0 at the distance it is asked for
// at and 1 where it is let go whatever the room; null within KEEP of the
// first, where it is not spare yet.
export const through = (d,at,linger) => d > at+KEEP ? (d-at)/linger : null

// The spare parts to let go, given how many bytes the city holds over its
// room. spares: [{through, bytes, seen}], in any order.
export function surplus(spares,over) {
  const out = []
  if (!(over > 0)) return out
  const order = [...spares].sort((a,b) => !!a.seen-!!b.seen || b.through-a.through || b.bytes-a.bytes)
  for (const s of order) {
    if (over <= 0) break
    if (!(s.bytes > 0)) continue
    out.push(s)
    over -= s.bytes
  }
  return out
}

const MB = 1048576
// The room a device gives the streamed city, in bytes: what index.js counts
// of tiles, their layers and the far tier, its boxes included.
// Asked for alone, standing still, the city is 180-200 MB at the median
// place on the light tier and 240 MB on the full one, 250-280 MB and 355 MB
// at one place in ten (with every region's boxes held: those under a full
// outline have since been let go, 14 MB at the median place on the light
// tier and 20 MB on the full one). The room leaves a phone about half of
// what it kept behind the player, and a computer nearly all of it.
//   low     the light tier
//   coarse  a phone or tablet
//   memory  navigator.deviceMemory in GB, where the browser tells
//   died    how many pages in a row the browser has ended in this tab
//           (alive.js): each takes a quarter off, as the page that follows
//           one that was ended should hold less than it did
export function room({low = false,coarse = false,memory,died = 0} = {}) {
  const base = !low ? 700 : !coarse ? 400 : memory <= 4 ? 260 : 300
  return Math.round(base*MB*Math.pow(.75,Math.max(0,Math.min(2,died))))
}
