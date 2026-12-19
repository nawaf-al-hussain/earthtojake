// What a device gives the game to hold: the bytes the streamed city may
// keep on the graphics card, and how many of the city's builders (the
// workers that make its tiles) the page keeps in play. It is made once, as
// the page starts, and everything that scales with the device reads it: the
// room the city lets its spare parts fill (island/spare.js), the distance it
// asks for parts within when that room is short (island/reach.js), and the
// number of builders (island/index.js).
//
// It is derived in this order:
//   1  what the browser says of the device: its tier (graphics.js, from the
//      pointer and navigator.deviceMemory), its cores, its card and its
//      screen;
//   2  a row of the table below, by class. Where the browser says no more
//      (an iPhone or iPad tells no memory) the class alone decides;
//   3  ?budget=N, which asks for N MB whatever the rest says.
// With nothing asked, a device holds exactly what its row says, on every
// visit: what earlier pages went through (one the browser ended, a
// graphics context it took away, a reload) never makes it hold less. A
// row a device cannot hold is made smaller for its whole class.

export const MB = 1048576
// What one builder holds of the page's own memory: its plan, the far data
// and its building heap.
export const BUILDER = 160*MB

// By class: MB of the streamed city on the card (what island/index.js
// counts of tiles, their layers and the far tier), and builders in play.
//   full    a computer on the full tier
//   light   a computer on the light tier (4 GB or less, or Low)
//   phone   a phone or tablet that tells more than 4 GB, or none
//   small   one that tells 4 GB or less
//   ipad, iphone  an Apple card behind a touch screen. Its browser ends a
//           page that holds much more than the city it has drawn, and did
//           within a second or two of a second builder starting.
// Asked for alone, standing still, the city is 185-205 MB at the median
// place on the light tier and 250 MB on the full one, 245-275 MB and
// 345 MB at one place in ten. A row leaves a phone about half of what it
// kept behind the player, and a computer nearly all of it.
export const CLASSES = {
  full:{city:700,builders:3},
  light:{city:400,builders:2},
  phone:{city:300,builders:2},
  small:{city:260,builders:2},
  ipad:{city:300,builders:1},
  iphone:{city:300,builders:1}
}

// The class of a device. gpu: the card's family (vitals.js); screen: its
// two sides in CSS pixels.
export function classOf({low = false,coarse = false,memory,gpu,screen} = {}) {
  if (!low) return 'full'
  if (!coarse) return 'light'
  if (gpu === 'apple') return Math.min(...(screen?.length ? screen : [0])) < 600 ? 'iphone' : 'ipad'
  return memory <= 4 ? 'small' : 'phone'
}

// The builders a tier may start: one fewer than the cores, and no more
// than its rows keep in play. The light tier loads with one. This is known
// before the card is, so the page can start them as it opens.
export function crew({low = false,cores} = {}) {
  const most = Math.max(1,Math.min(low ? CLASSES.light.builders : CLASSES.full.builders,(cores || 2)-1))
  return {most,first:low ? 1 : most}
}

// The budget. ask: ?budget's value.
//   kind     the class
//   bytes    the streamed city on the card
//   workers  builders in play
//   own      the class's own bytes and builders, before the ask
//   scale    bytes over the class's own: 1 with nothing asked
//   asked    whether ?budget chose the bytes
export function budget({low = false,coarse = false,memory,cores,gpu,screen,ask} = {}) {
  const kind = classOf({low,coarse,memory,gpu,screen}), row = CLASSES[kind]
  const most = Math.min(row.builders,crew({low,cores}).most)
  const asked = ask != null && ask !== '' && Number(ask) > 0 ? Number(ask) : null
  const bytes = Math.round((asked ?? row.city)*MB)
  const scale = bytes/(row.city*MB)
  // Fewer bytes keep fewer builders, and more bytes no more than the
  // class's own. The full tier starts all of its with the page and keeps
  // them: only the light tier starts them again in play (island/index.js).
  const workers = low ? Math.max(1,Math.min(most,Math.floor(row.builders*scale+1e-9))) : most
  return Object.freeze({kind,bytes,workers,scale,asked:asked !== null,
    own:Object.freeze({bytes:row.city*MB,workers:most})})
}
