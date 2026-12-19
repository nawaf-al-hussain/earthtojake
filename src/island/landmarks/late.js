// Landmarks whose near model is built when it is wanted, not held from the
// start.
//
// The registry builds every landmark once as the island loads: its far
// silhouette, its colliders and its near model. The near model is drawn only
// while the tile the landmark stands on is shown, yet every one of them
// waited on the card from the first frame, most of them miles from the
// player. A landmark listed here gives its near model up after that first
// build. The page builds it again each time its tile is asked for, while
// the tile is on its way, and lets it go with the tile (index.js). A build
// gives the same model every time, so what is drawn is what was.
//
// What a landmark must be to be listed:
//   quick   built in a couple of milliseconds: the build runs between two
//           frames of play and cannot be split. The slower ones (the Empire
//           State Building, Grand Central, the garden, Times Square and
//           others) are built once and held, as before.
//   plain   every near item a geometry for one of the island's shared
//           materials. Those are compiled while loading; a material of the
//           landmark's own would be compiled in the frame that first draws
//           it, and an object of its own may bring one.
//   small   every mesh under the size the scenery is cut into squares at
//           (perf/chunks.js), which is done once, at the start.
//   quiet   a second build registers nothing with the page: no lights, no
//           glows, no tick (api.again, landmarks/index.js).
// plain and small are checked again as the island loads: a landmark that
// stops being either is held from the start.
export const LATE = new Set([
  'madison-square',
  'highline-1','highline-2','highline-3','highline-4','highline-5','highline-6','highline-7','highline-8','highline-9',
  'cathedral','bronze','greenslab','stilts','riverslab',
  'blade','tallest','cascade','diagrid',
  'rods','arena','marquee','timesplaza',
  'dakota','twintemples','spiral','museumfront','divine',
  'exchange','fifth-south','fifth-north'
])

const triangles = g => (g.index ? g.index.count : g.attributes.position.count)/3

// Whether a landmark's near model is built late. near: the items of its
// first build; limit: triangles a mesh may hold and still be drawn whole.
export function late(id,near,limit = Infinity) {
  return LATE.has(id) && near.length > 0 &&
    near.every(i => !i.isObject3D && typeof i.material === 'string' && i.geometry && triangles(i.geometry) < limit)
}
