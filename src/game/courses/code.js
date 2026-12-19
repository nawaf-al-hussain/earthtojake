// A course a player made, written into a link: its city, its start and its
// orbs in order, in the address's fragment (#c=...). The fragment never
// leaves the browser, so a course travels in the link alone and nothing is
// stored anywhere else. It holds numbers only: no name and no other text.
// This file has no imports, so the page can read a link's city before
// anything else loads (map.js), and the tests can read it all.
//
// The fragment reads `#c=1m.<data>`: the format (1), the city (m for
// Manhattan, s for Sunset City), a dot, then the data in base64url:
//   the start, in decimetres: x, y and z of the feet of a body whose middle
//   is the start orb's, a metre under it (FEET);
//   the number of orbs, 1 to MOST;
//   each orb's x, y and z in decimetres from the one before it, the first
//   from those feet;
//   two check bytes over all of that.
// Every number is a zigzag varint: seven bits a byte, so a step of under
// 6 m takes one byte and one under 800 m two.

export const FORMAT = 1
// The most orbs a course holds: two dozen and more is already a long run
// through either city, and the link stays well under 500 characters.
export const MOST = 30
// Every orb is a sphere the size of the cities' own checkpoints.
export const RADIUS = 13
// The least distance between the centres of any two orbs: two radii and a
// little room, so no two ever overlap and each is its own target.
export const SPACING = 2*RADIUS+4
// What a link may hold at most, in characters: more than 30 orbs at the
// farthest steps the cities allow can take, far less than anything abusive.
export const LONGEST = 600
// How far from the city's origin any point may be, and how low and high,
// in metres. The city's own edges are checked once it is built (place.js).
export const REACH = 20000, LOW = -30, HIGH = 600
// How far a body's middle is over its feet: the start orb's middle over
// the start the link holds.
export const FEET = 1

export const cities = {m:'manhattan', s:'sunset'}
const letters = Object.fromEntries(Object.entries(cities).map(([k,v])=>[v,k]))
const DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
const VALUE = new Map([...DIGITS].map((c,i)=>[c,i]))

function base64(bytes) {
  let out = ''
  for (let i = 0; i < bytes.length; i += 3) {
    const n = bytes[i]<<16 | (bytes[i+1] ?? 0)<<8 | (bytes[i+2] ?? 0)
    const count = Math.min(3,bytes.length-i)+1
    for (let k = 0; k < count; k++) out += DIGITS[n>>(18-6*k) & 63]
  }
  return out
}

// The bytes of base64url text, or null for any other character or a
// length no bytes make.
function unbase64(text) {
  if (text.length%4 === 1) return null
  const bytes = []
  for (let i = 0; i < text.length; i += 4) {
    let n = 0, count = 0
    for (let k = 0; k < 4; k++) {
      const c = text[i+k]
      if (c === undefined) { n <<= 6; continue }
      const v = VALUE.get(c)
      if (v === undefined) return null
      n = n<<6 | v
      count++
    }
    for (let k = 0; k < count-1; k++) bytes.push(n>>(16-8*k) & 255)
  }
  return bytes
}

// Sixteen bits of FNV-1a over the bytes.
function check(bytes) {
  let h = 0x811c9dc5
  for (const b of bytes) h = Math.imul(h^b,16777619)>>>0
  return [(h>>>24^h>>>8) & 255, (h>>>16^h) & 255]
}

function put(bytes,n) {
  let z = n<0 ? -2*n-1 : 2*n
  while (z >= 128) { bytes.push(z%128 | 128); z = Math.floor(z/128) }
  bytes.push(z)
}

// Reads numbers in turn from the bytes; undefined past the end, or for a
// number longer than four bytes, which no course needs.
function reader(bytes,end) {
  let at = 0
  return {
    next() {
      let z = 0, scale = 1
      for (let k = 0; k < 4; k++) {
        if (at >= end) return undefined
        const b = bytes[at++]
        z += (b & 127)*scale
        if (b < 128) return z%2 ? -(z+1)/2 : z/2
        scale *= 128
      }
      return undefined
    },
    get at() { return at }
  }
}

const whole = n => Math.round(n) || 0
const within = (x,y,z) => Math.abs(x) <= REACH && Math.abs(z) <= REACH && y >= LOW && y <= HIGH

// The text after `#c=` for a course: its start orb's middle, a metre over
// the feet the link holds, and its orbs, all to the decimetre, as the
// maker keeps them. Null for a course the link cannot hold: no orbs,
// too many, or a point beyond the reach.
export function encode({city,start,orbs}) {
  const letter = letters[city]
  if (!letter || !start || !orbs?.length || orbs.length > MOST) return null
  const bytes = []
  const s = [start.x,start.y-FEET,start.z].map(n=>whole(n*10))
  if (!within(s[0]/10,s[1]/10,s[2]/10)) return null
  for (const n of s) put(bytes,n)
  put(bytes,orbs.length)
  let last = s
  for (const orb of orbs) {
    const p = [orb.x,orb.y,orb.z].map(n=>whole(n*10))
    if (!within(p[0]/10,p[1]/10,p[2]/10)) return null
    for (let k = 0; k < 3; k++) put(bytes,p[k]-last[k])
    last = p
  }
  bytes.push(...check(bytes))
  return FORMAT+letter+'.'+base64(bytes)
}

// The course in that text, or null for anything else: another format or
// city, characters base64url does not use, a broken check, a count of
// none or past MOST, a point past the reach, bytes left over, text past
// LONGEST, or anything but the one way encode() writes that course. It
// reads at most MOST orbs whatever the text claims.
export function decode(text) {
  if (typeof text !== 'string' || text.length > LONGEST) return null
  const head = /^(\d)([a-z])\.([A-Za-z0-9_-]+)$/.exec(text)
  if (!head || Number(head[1]) !== FORMAT || !cities[head[2]]) return null
  const bytes = unbase64(head[3])
  if (!bytes || bytes.length < 6) return null
  const end = bytes.length-2, [a,b] = check(bytes.slice(0,end))
  if (a !== bytes[end] || b !== bytes[end+1]) return null
  const read = reader(bytes,end)
  const s = [read.next(),read.next(),read.next()]
  if (s.some(n=>n === undefined)) return null
  if (!within(s[0]/10,s[1]/10,s[2]/10)) return null
  const start = {x:s[0]/10,y:(s[1]+10*FEET)/10,z:s[2]/10}
  const count = read.next()
  if (!Number.isInteger(count) || count < 1 || count > MOST) return null
  const orbs = []
  let last = s
  for (let i = 0; i < count; i++) {
    const p = [read.next(),read.next(),read.next()]
    if (p.some(n=>n === undefined)) return null
    for (let k = 0; k < 3; k++) p[k] += last[k]
    if (!within(p[0]/10,p[1]/10,p[2]/10)) return null
    orbs.push({x:p[0]/10,y:p[1]/10,z:p[2]/10})
    last = p
  }
  if (read.at !== end) return null
  const course = {city:cities[head[2]],start,orbs,code:text}
  // One course, one way to write it: a link that says the same thing
  // another way (spare bits, padded numbers) is not this game's.
  return encode(course) === text ? course : null
}

// The course text in an address's fragment, or null: `#c=` and what
// follows, up to another parameter.
export function fragment(hash) {
  if (typeof hash !== 'string' || !hash.startsWith('#c=')) return null
  const text = hash.slice(3).split('&')[0]
  return text || null
}

// The city a link's course is in, read from its first characters alone.
export function linkCity(hash) {
  const m = /^#c=(\d)([a-z])\./.exec(typeof hash === 'string' ? hash : '')
  return m && Number(m[1]) === FORMAT ? cities[m[2]] ?? null : null
}

// A short name for a course, the same for the same course: the key its
// best time is kept under in this browser.
export function nameOf(code) {
  let h = 0x811c9dc5, g = 0x01000193
  for (let i = 0; i < code.length; i++) {
    h = Math.imul(h^code.charCodeAt(i),16777619)>>>0
    g = Math.imul(g^code.charCodeAt(i),2246822507)>>>0
  }
  return h.toString(36)+g.toString(36)
}
