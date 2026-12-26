// What a device gives the game to hold: one number of bytes, made once as
// the page starts, and everything that grows with the device is sized from
// it. It is spent on two things, which a browser may count as one sum:
//   builders  the workers that make the streamed city's tiles, each with its
//             own plan, far data and building heap (BUILDER);
//   the card  what is left: every buffer and texture the page asks the
//             graphics card for, as the page itself counts them
//             (render/held.js).
// A streamed city fills the card's part and no more (island/index.js,
// room). What the scene holds whatever is decided comes first, counted as
// it stands; the city has the rest, and spends it by what each part is
// worth (island/reach.js): the tiles the player could touch and the far
// tier, then tiles to the ring's edge, their mid layers and their finest,
// the nearest first; and what is left keeps parts behind the player for a
// turn back (island/spare.js). A larger map, or one with more to hold from
// the start, reaches less far into that order on the same device, and a
// smaller one further: nothing here knows a city. Where the bytes are few
// the painted sheets go to the card smaller (render/budget.js), fewer of
// the builders' answers wait on the page, and what can wait for the first
// touch does (the sounds).
//
// What a device is counted as is said here and nowhere else, in two steps,
// as the page learns of it: its tier as the page starts (lightTier), which the
// builders and the scene are made for before there is a graphics card; and
// its memory once the card has said whose it is (memoryOf).
//
// The budget is 230 MB for each GB of memory the page can count on:
//   what the device tells, no less than 2 GB and no more than its tier's
//   figure, 8 on the full tier and 4 on the light one; and its tier's
//   figure where it tells nothing. A phone that told 2 was counted at 4
//   for a time, as the browser ends fewer than three in a hundred of an
//   Android phone's pages. Of the phones with the weakest cards, two in
//   three of which tell 4 GB or less, it ended one in seven, half of them
//   while the city was being built and a quarter as it was first drawn;
//   2.2 GB on an iPhone or iPad. Their browser tells no memory, and gives
//   a page the same room whatever the device has. It ended four in ten of
//   their pages in the streamed city while they held far more than this,
//   which turned out to follow how the city was drawn, not what it held
//   (island/perf/runs.js): they were held at 2 while that was looked for,
//   and the figure rises a step at a time as the count of pages ended
//   shows what they keep.
// ?budget=N asks for N MB whatever the device says.
// A device holds the same on every visit: what earlier pages went through
// (one the browser ended, a graphics context it took away, a reload) is
// never asked.

export const MB = 1048576
// What one builder holds of the page's own memory.
export const BUILDER = 160*MB
// The budget for each GB of memory.
export const EACH = 230*MB
// A device with less than this is short: its sheets go to the card at half
// their size, and half again for each halving below it.
export const SHORT = 512*MB

// Whether a device is on the light tier: one held in the hand (coarse),
// one that tells 4 GB of memory or less, or one whose player chose Low.
export const lightTier = ({coarse = false,memory,mode} = {}) => coarse || memory <= 4 || mode === 'low'

// The GB of memory a page can count on. memory: what the browser tells
// of it, if anything; gpu: the card's family (vitals.js).
export const memoryOf = ({low = false,coarse = false,memory,gpu} = {}) =>
  gpu === 'apple' && coarse ? 2.2 : Math.min(low ? 4 : 8,Math.max(2,memory ?? Infinity))

// The builders a tier may start: one fewer than the cores, three at most
// and two on the light tier, which loads with one. This is known before
// the card is, so the page can start them as it opens.
export function crew({low = false,cores} = {}) {
  const most = Math.max(1,Math.min(low ? 2 : 3,(cores || 2)-1))
  return {most,first:low ? 1 : most}
}

// The budget. ask: ?budget's value.
//   bytes     the whole of it
//   builders  the builders in play: one for each 2 GB of memory's worth,
//             and no more than the tier starts
//   card      what is left for the graphics card
//   waiting   the bytes of the builders' answers that may wait on the page
//             (island/index.js)
//   sheets    the most of its painted size a sheet is sent to the card at
//   ahead     whether the sounds are decoded while the page loads, and not
//             at the first touch
//   asked     whether ?budget chose the bytes
export function budget({low = false,coarse = false,memory,cores,gpu,ask} = {}) {
  const asked = ask != null && ask !== '' && Number(ask) > 0
  const bytes = Math.round(asked ? Number(ask)*MB : memoryOf({low,coarse,memory,gpu})*EACH)
  const builders = Math.max(1,Math.min(crew({low,cores}).most,Math.floor(bytes/(2*EACH))))
  return Object.freeze({bytes,builders,card:Math.max(0,bytes-builders*BUILDER),waiting:bytes/32,
    sheets:Math.min(1,2**Math.floor(Math.log2(bytes/SHORT))),ahead:bytes >= SHORT,asked})
}
