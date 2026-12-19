// A captured mouse reports how far it moved since the last event. Some
// browsers, Chromium on Windows above all and most with fast-polling mice,
// now and then report one move far larger than the hand made, in any
// direction, and the view would snap to it. No hand jumps like that: it
// speeds up over a few events and slows down over a few more.
//
// take(dx, dy, time) says what to turn the view by for one event, or null
// for nothing. A move up to `floor` pixels is always taken as it comes, as
// is one up to `ratio` times as fast as the fastest of the last `memory`
// milliseconds, so a flick, however quick, turns the view exactly as it
// did. A move larger than both is held back an event: if the next one
// carries on the same way at a speed to match, the hand really is moving
// that fast and both are taken together; if not, it was no move at all,
// and it is dropped. reset() forgets the past, as a new capture, a lost
// focus or a hidden page should: the first move after one is held to the
// floor.
export function steady({floor = 160, ratio = 4, memory = 120} = {}) {
  // Recent speeds in pixels a millisecond, with their times.
  const recent = []
  let last = null, doubt = null
  function remember(size, gap, time) {
    recent.push({time, speed:size/gap})
  }
  return {
    take(dx, dy, time) {
      const size = Math.hypot(dx, dy)
      // The time this event's move took, within reason: events can arrive
      // a millisecond apart, and the first after a rest says nothing.
      const gap = last === null ? memory : Math.min(memory, Math.max(1, time - last))
      last = time
      while (recent.length && time - recent[0].time > memory) recent.shift()
      let fastest = 0
      for (const r of recent) fastest = Math.max(fastest, r.speed)
      const held = doubt
      doubt = null
      if (held && time - held.time <= memory && dx*held.dx + dy*held.dy > 0 &&
        size*ratio >= held.size) {
        // The hand carries on: the held move was real.
        remember(held.size, held.gap, held.time)
        remember(size, gap, time)
        return {dx:held.dx + dx, dy:held.dy + dy}
      }
      if (size <= floor || size <= ratio*fastest*gap) {
        remember(size, gap, time)
        return {dx, dy}
      }
      doubt = {dx, dy, size, gap, time}
      return null
    },
    reset() {
      recent.length = 0
      last = doubt = null
    }
  }
}
