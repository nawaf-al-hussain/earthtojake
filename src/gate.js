// A gate on what is held at once, by its cost (bytes, say). admit(cost)
// answers once there is room for that much under the bound, in the order
// asked; done(cost) gives it back and lets in whoever waits. A cost over
// the bound passes alone, once nothing is held: waiting makes it no smaller.
// admit(cost,pass) calls pass instead, at once if there is room.
// within: a gate this one is inside. What this one lets in, by its own
// bound alone, is counted there too: it stands in the way of that gate's
// own asks, and they never stand in its way.
export function gate(bound,within = null) {
  const waiting = [], watching = new Set()
  // inner: the part of what is held that gates inside this one let in.
  let held = 0, inner = 0
  const fits = cost => held === inner || held+cost <= bound
  function take(cost) {
    held += cost
    within?.lend(cost)
  }
  function open() {
    while (waiting.length && fits(waiting[0].cost)) {
      const {cost,pass} = waiting.shift()
      take(cost)
      pass()
    }
  }
  // Some was given back: whoever waits, then whoever watches.
  function freed() {
    open()
    for (const told of [...watching]) told()
  }
  return {
    admit(cost,pass) {
      if (!pass) return new Promise(pass => this.admit(cost,pass))
      waiting.push({cost,pass})
      open()
    },
    done(cost) {
      const back = Math.min(cost,held-inner)
      held -= back
      within?.lend(-back)
      freed()
    },
    // For whoever keeps a queue of its own and would not wait in this
    // one: whether cost would be let in now, take(cost) to count it at
    // once (asked or not), and watch(told) to be told whenever some is
    // given back; that answers with what ends the watch.
    room:cost => !waiting.length && fits(cost),
    take,
    watch(told) {
      watching.add(told)
      return () => watching.delete(told)
    },
    // For a gate inside this one: what it let in, or (below zero) was
    // given back.
    lend(cost) {
      held += cost
      inner += cost
      within?.lend(cost)
      if (cost < 0) freed()
    },
    // As admit(cost,pass), and answers with what gives the cost back, once.
    // Called before the cost is let in, that gives it back as soon as it is.
    hold(cost,pass) {
      let inside = false, gone = false
      this.admit(cost,() => {
        inside = true
        pass?.()
        if (gone) this.done(cost)
      })
      return () => {
        if (gone) return
        gone = true
        if (inside) this.done(cost)
      }
    },
    get held() { return held },
    get waiting() { return waiting.length }
  }
}
