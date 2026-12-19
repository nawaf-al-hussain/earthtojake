// Whether this browser plays with others in the city (crowd/), or single
// player: chosen in the Multiplayer panel, kept in this browser. In single
// player, nothing of the crowd is fetched, made or joined.
const key = 'swing-multiplayer'

// The kinds of device where it starts off until turned on: none. One word
// here starts them off, e.g. ['iphone'].
export const OFF_AT_FIRST = []

// What kind of device this is, as OFF_AT_FIRST names them.
export function kind(nav = globalThis.navigator) {
  const agent = nav?.userAgent ?? ''
  if (/iPhone|iPod/.test(agent)) return 'iphone'
  if (/iPad/.test(agent) || /Macintosh/.test(agent) && nav.maxTouchPoints > 1) return 'ipad'
  if (/Android/.test(agent)) return /Mobile/.test(agent) ? 'android' : 'tablet'
  return 'desktop'
}

export function multiplayer({storage = () => localStorage, device = kind(), first = OFF_AT_FIRST} = {}) {
  let on = !first.includes(device)
  try {
    const kept = storage().getItem(key)
    if (kept === 'on' || kept === 'off') on = kept === 'on'
  } catch { /* Storage unavailable. This page only. */ }
  return {
    get on() { return on },
    set(value) {
      on = !!value
      try { storage().setItem(key, on ? 'on' : 'off') } catch { /* This page only. */ }
    }
  }
}
