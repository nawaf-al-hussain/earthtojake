// Reach from bytes. A device with room for its class's city asks for every
// part within fixed distances of the player (index.js: REACH, MID, FINE).
// One whose budget is smaller (budget.js: by ?budget, or a class's row
// made smaller) spends it by what each part is worth, the nearest and
// most seen first, and stops where the city's bytes would pass it. The
// fixed distances are then the most it asks for, and what does not fit is
// held back, in this order:
//   the richer layers no eye can reach yet (a mid layer is asked for some
//   60 m before its first pixel shows), the farthest first;
//   the richer layers in sight, the farthest through its sight first, so a
//   tile's finest goes before its mid layer;
//   tiles themselves past the near ring, the farthest first. Such a tile
//   is still drawn, by the far tier.
// A tile within the near ring of the player, or of where the player is
// heading, is never held back: its colliders come with it, whatever the
// budget. The far tier is not spent either: a region's boxes are nearly as
// many bytes as its full outline, and take its place.

// A part is asked for while the bytes up to it stay this share under the
// budget, and let go only once they pass it: between the two it stays as
// it is, so a part at the edge is not built and let go in turns.
export const BAND = .1

// The most the tiles' ring may stretch past its fixed distance on a device
// with more room than its class's own: 1, so no device reaches farther than
// its tier does. Above 1 the ring grows with the budget up to this many
// times its distance, and the tiles it adds are spent like any other.
export const FARTHER = 1
export const farther = scale => Math.min(FARTHER,Math.max(1,scale || 1))

// What a part will hold on the card, before it has been built: its tile's
// packed bytes (the index tells them) times what parts of its kind have
// come to for each of theirs on this device. PRIOR is that figure before
// any have come, by tier: bytes on the card for a packed byte, and how much
// more an Apple card's padded attributes make it (render/pad.js). It counts
// for as much as two tiles of the usual size (weight, in packed bytes). A
// part built once is remembered at its true size, so one let go and asked
// for again is not judged by a guess that could differ.
export const PRIOR = {low:{base:400,mid:1050,fine:5300},high:{base:400,mid:1050,fine:7400},padded:1.11}
export function sizes({low = false,pads = false} = {},weight = 4000) {
  const seen = new Map(), sums = {}, prior = low ? PRIOR.low : PRIOR.high, more = pads ? PRIOR.padded : 1
  const sum = kind => sums[kind] ??= {packed:weight,bytes:weight*(prior[kind] ?? 0)*more}
  return {
    learn(kind,key,packed,bytes) {
      const id = kind+' '+key, was = seen.get(id), s = sum(kind)
      if (!(bytes >= 0) || was === bytes) return
      if (was === undefined) s.packed += packed
      s.bytes += bytes-(was ?? 0)
      seen.set(id,bytes)
    },
    of(kind,key,packed) {
      const s = sum(kind)
      return seen.get(kind+' '+key) ?? Math.round(packed*s.bytes/s.packed)
    },
    ratio(kind) { const s = sum(kind); return s.bytes/s.packed }
  }
}

// Where a part stands in the order it is spent in: lower is worth more.
//   kind    'base', or a richer layer's name
//   d       its distance: for a tile the nearer of the player and the place
//           they are heading for, for a layer the player's
//   rings   {near, reach, sight: {mid, fine}}: the near ring, the tiles'
//           ring, and how far each layer can be seen
// A layer out of sight is worth UNSEEN or more.
export const UNSEEN = 3
export function worth(kind,d,rings) {
  if (kind === 'base') return d <= rings.near ? -1 : Math.min(.99,d/(2*rings.reach))
  // The tile underfoot counts as a metre off, so that its finest layers
  // still go before its mid ones.
  const through = Math.max(1,d)/rings.sight[kind]
  return through <= 1 ? 1+through : UNSEEN+through-1
}

// Spend a budget on parts. parts: [{key, kind, d, worth, bytes, held,
// must}], held when the part stands or is on its way. limit: the budget in
// bytes; fixed: what is held whatever is decided here. Returns
//   verdict  by key: 'ask' (build it), 'keep' (leave it as it is), 'shed'
//            (let it go) or 'wait' (not built, for room)
//   spent    the bytes of fixed and of every part asked for or kept
//   back     by kind, what waits or is shed: {parts, bytes, from}, from
//            being the nearest of them
// Parts are taken in order of worth. One that would pass the budget is
// held back, and with it every part of its kind behind it: a ring ends
// where the budget does, with no part missing inside it. The other kind of
// layer goes on while it fits (a tile's mid layer is a fifth of its
// finest), but nothing out of sight does once a part in sight is held
// back, and no layer once a tile is.
export function spend(parts,limit,{fixed = 0,band = BAND} = {}) {
  const soft = limit*(1-band), verdict = new Map(), back = {}, shut = new Set()
  let sum = fixed, spent = fixed
  for (const part of [...parts].sort((a,b) => a.worth-b.worth || a.d-b.d)) {
    const open = !shut.has(part.kind) && !shut.has('base') && !(shut.size && part.worth >= UNSEEN), to = sum+part.bytes
    const fits = part.must || open && to <= soft, stays = fits || open && to <= limit
    if (stays) sum = to
    else shut.add(part.kind)
    const v = part.held ? stays ? 'keep' : 'shed' : fits ? 'ask' : 'wait'
    verdict.set(part.key,v)
    if (v === 'ask' || v === 'keep') { spent += part.bytes; continue }
    const b = back[part.kind] ??= {parts:0,bytes:0,from:Infinity}
    b.parts++
    b.bytes += part.bytes
    b.from = Math.min(b.from,part.d)
  }
  return {verdict,spent,back}
}

// What a device's budget comes to at one moment, for whoever asks the page
// (ctx.island.budget). All in bytes.
//   budget   the device's (budget.js), or none
//   room     what the city may hold, and firm whether it is spent by worth
//   held     what stands on the card by kind: {base, mid, fine, far}
//   coming   {parts, bytes}: what is asked for and on its way, at the bytes
//            it is thought to come to
//   back     what the budget does not reach (spend above)
//   card     what the card was asked to hold in all: {buffers, textures}
// Returns the same and what follows from it:
//   city     the sum of what is held
//   free     the room left once what is coming has come
//   short    the bytes of what the budget does not reach: held back when
//            firm, asked for all the same when not
//   rest     the card's buffers that are no part of the count: what is held
//            for the whole island from the start (the water and shores, the
//            bridges, the railways, the parks, traffic, the player) and what
//            the city's own count leaves out
export function account({budget = null,room = Infinity,firm = false,held = {},coming = {parts:0,bytes:0},back = {},card = null} = {}) {
  const spent = {base:held.base || 0,mid:held.mid || 0,fine:held.fine || 0,far:held.far || 0}
  const city = spent.base+spent.mid+spent.fine+spent.far
  const short = Object.values(back).reduce((sum,b) => sum+b.bytes,0)
  return {
    budget:budget && {kind:budget.kind,bytes:budget.bytes,own:budget.own.bytes,scale:budget.scale,asked:budget.asked,workers:budget.workers},
    room,firm,spent,city,coming,free:room-city-coming.bytes,back,short,
    rest:card ? Math.max(0,card.buffers-city) : null,textures:card ? card.textures : null,
  }
}
