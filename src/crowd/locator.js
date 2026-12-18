// The friend locator's decisions, kept pure so a page is not needed to test
// them: who may be picked from the roster, when a pick survives, and what
// the chip says. The drawing lives in overlays.js. Nothing here touches the
// wire — the room already sends everything the locator reads (roster slots,
// names, your own id), so the feature adds no traffic and no protocol.
//
// Ids are the room's session ids, fresh on every reconnect (room.js's
// freshId): a pick is a pick of this connection only, and a stale id is
// simply a player who is gone.

// A slot goes quiet on the same clock the crowd drops it on: index.js holds
// a silent player SILENT=4000 ms before fading them out. Past that — or
// while fading — the chip keeps the name and lets the metres go to '…'.
export const STALE_MS = 4000

// May this roster click become the pick? Not yourself, not someone the room
// no longer carries, and only a real id. Anyone else is fair, named or not.
export function pick(id, me, live) {
  if (!Number.isInteger(id) || id === me) return null
  return live.some(s => s.id === id) ? id : null
}

// The pick survives only while the room still carries that player. An empty
// live — your own socket closed, or the room not yet answered — drops the
// pick, and after a reconnect the fresh ids never wake an old one.
export function keep(selected, live) {
  if (!Number.isInteger(selected)) return null
  return live.some(s => s.id === selected) ? selected : null
}

// Quiet too long, or already fading: the way stays, the metres stop.
export function stale(slot, t0) {
  return !slot || slot.fading > 0 || !(t0 - slot.last <= STALE_MS)
}

// The chip's text, or null when there is nothing honest to show: no slot,
// or a position not yet filled with numbers (a slot exists a breath before
// its first state lands), or no position of your own to measure from.
export function chipLabel(name, slot, t0, px, py, pz) {
  if (!slot) return null
  if (![slot.x, slot.y, slot.z, px, py, pz].every(Number.isFinite)) return null
  const d = Math.hypot(slot.x - px, slot.y - py, slot.z - pz)
  return name + '  ' + (stale(slot, t0) ? '…' : Math.round(d) + ' m')
}
