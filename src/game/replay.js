// The ghost replay: a finished run, recorded small enough to ride on the
// leaderboard's own rows and honest enough to race against. This file has
// no imports and touches nothing of the page or the DOM — the game and the
// Worker's leaderboard both read it, the same bytes both sides.
//
// SWGR1 — a replay is a gzip of this, base64-text when it travels:
//
//   header
//     'SWGR'            the format's own mark
//     u8  version       1
//     u8  rate          samples a second (10)
//     u16 count         samples written (little-endian throughout)
//     u16 rings         the course's checkpoints, as the run's splits
//     u32 timeCs        the run's own time, in hundredths of a second
//     f32 x3            where the run started
//     u32 × rings       the run's splits, cumulative hundredths
//   samples, count of them, each 1/`rate` seconds apart:
//     varint ×3         the position less the last read one, centimetres,
//                       zigzagged (the first sample reads from the start)
//     u8                the yaw, 1/256 of a turn
//     u8                the pose: bits 0-2 the mode (MODES), bits 3-4 the
//                       hand (0 none, 1 left, 2 right)
//   events
//     u16 count         the web's own story: a cast or a release each
//     per event:
//       u16             the sample it happens at
//       u8              the hand (0 a release, 1 left, 2 right)
//       i16 ×3          a cast only: the anchor less that sample's
//                       position, sixteenths of a metre
//
// Every reading is bounded: a replay is at most MOST_SAMPLES long (six
// minutes), MOST_EVENTS events, MOST_BYTES bytes compressed and
// MOST_BASE64 characters of base64, and nothing a sample step shows may be
// faster than MOST_SPEED lets anyone fly. A replay that fails any bound,
// or one that does not agree with the run it arrived with (its own time
// and splits, its length, where it started), is not a ghost: it is
// dropped, and the run itself still stands.

export const RATE = 10
export const MOST_SAMPLES = 6000
export const MOST_EVENTS = 2048
export const MOST_BYTES = 65536
export const MOST_BASE64 = 48000
// Only a teleport reads faster than this. The motor's own ceiling in the
// air is far under it; a course's fastest floors ride a top speed well
// under it too (courses/course.js), so the cap exists to refuse a jump,
// not a flight.
export const MOST_SPEED = 240
export const MODES = ['ground','air','swing','wall','vault','swim','jump','land']
const REACH = 131000          // centimetres a web may reach (motor.js), in the unit the deltas use
const ANCHOR_UNITS = 16       // the anchor's offsets travel in sixteenths of a metre
const ANCHOR_MOST = 32767     // |offset| an i16 holds, in those sixteenths

// ---------------------------------------------------------------- base64

export function toBase64(bytes) {
  let text = ''
  for (let i = 0; i < bytes.length; i += 0x8000)
    text += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000))
  return typeof btoa === 'function' ? btoa(text) : Buffer.from(text, 'binary').toString('base64')
}

export function fromBase64(text) {
  const raw = typeof atob === 'function' ? atob(text) : Buffer.from(text, 'base64').toString('binary')
  const bytes = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
  return bytes
}

// The base64 text of a replay, read back as bytes under both of the
// storage's own bounds: how long the text may be, and how many bytes it
// may name. Anything else is not a replay this game carried.
export function bytesOf(text) {
  if (typeof text !== 'string' || text.length < 8 || text.length > MOST_BASE64) return null
  let bytes
  try { bytes = fromBase64(text) } catch { return null }
  return bytes.length > MOST_BYTES ? null : bytes
}

// ------------------------------------------------------------------ gzip

// A replay rides compressed when the page (or the Worker) can compress;
// the packed form is read either way, by its own magic.
export async function zipReplay(bytes) {
  if (typeof CompressionStream === 'undefined') return bytes
  try {
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'))
    return new Uint8Array(await new Response(stream).arrayBuffer())
  } catch { return bytes }
}

const gzipped = bytes => bytes.length > 2 && bytes[0] === 0x1f && bytes[1] === 0x8b

export async function unzipReplay(bytes) {
  if (!gzipped(bytes)) return bytes
  if (typeof DecompressionStream === 'undefined') return null
  try {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
    const out = new Uint8Array(await new Response(stream).arrayBuffer())
    return out.length > MOST_BYTES ? null : out
  } catch { return null }
}

// ------------------------------------------------------------ the format

const zig = n => n < 0 ? (-n) * 2 - 1 : n * 2
const unzig = n => (n >>> 1) ^ -(n & 1)

const putVarint = (out, n) => {
  n >>>= 0
  while (n >= 0x80) { out.push(n & 127 | 128); n >>>= 7 }
  out.push(n)
}

function getVarint(view, at, end) {
  let n = 0, shift = 0, byte
  for (let i = 0; i < 5; i++) {
    if (at >= end) return null
    byte = view.getUint8(at++)
    n |= (byte & 127) << shift
    if (byte < 128) return [n >>> 0, at]
    shift += 7
  }
  return null
}

// A recording as the game keeps it: {rate, timeCs, start, splits, samples,
// events}. `samples` are [x, y, z, yaw, pose] with the yaw in turns (0-1,
// the recorder turns the motor's radians itself) and the pose a
// mode-and-hand byte; `events` are [index, hand, ax, ay, az], the anchor
// offsets only where a hand holds (sixteenths of a metre).
export function packReplay(rec) {
  if (!rec || rec.version !== 1 || rec.rate !== RATE) return null
  const {timeCs, start, splits, samples, events} = rec
  const count = samples.length, rings = splits.length
  if (!Number.isSafeInteger(timeCs) || timeCs < 0 || timeCs > 0xffffffff) return null
  if (count < 2 || count > MOST_SAMPLES) return null
  if (!rings || rings > MOST_SAMPLES) return null
  if (!Array.isArray(start) || start.length !== 3 ||
      ![0, 1, 2].every(i => Number.isFinite(start[i]) && Math.abs(start[i]) < 1e7)) return null
  if (!splits.every(Number.isSafeInteger) || splits.some((s, i) => s <= (splits[i-1] || 0) || s > 0xffffffff)) return null
  if (events.length > MOST_EVENTS) return null

  const body = []
  for (let i = 0; i < count; i++) {
    const [x, y, z, yaw, pose] = samples[i]
    const from = i ? samples[i - 1] : start
    const dx = Math.round((x - from[0]) * 100), dy = Math.round((y - from[1]) * 100), dz = Math.round((z - from[2]) * 100)
    if (!Number.isFinite(dx) || !Number.isFinite(dy) || !Number.isFinite(dz) ||
        Math.abs(dx) > REACH * 32 || Math.abs(dy) > REACH * 32 || Math.abs(dz) > REACH * 32) return null
    if (!(pose >= 0 && pose < 256) || !(yaw >= 0 && yaw < 1)) return null
    putVarint(body, zig(dx)); putVarint(body, zig(dy)); putVarint(body, zig(dz))
    body.push(Math.round(yaw * 256) & 255, pose)
  }
  for (const [index, hand, ax, ay, az] of events) {
    if (!Number.isSafeInteger(index) || index < 0 || index >= count) return null
    if (!(hand === 0 || hand === 1 || hand === 2)) return null
    if (hand && (![ax, ay, az].every(Number.isFinite) ||
        Math.abs(ax) > ANCHOR_MOST || Math.abs(ay) > ANCHOR_MOST || Math.abs(az) > ANCHOR_MOST)) return null
  }

  const head = 4 + 1 + 1 + 2 + 2 + 4 + 12 + 4 * rings
  const eventsHead = events.reduce((n, [, hand]) => n + (hand ? 9 : 3), 0)
  const out = new Uint8Array(head + 2 + body.length + eventsHead)
  const view = new DataView(out.buffer)
  out.set([0x53, 0x57, 0x47, 0x52], 0)          // 'SWGR'
  view.setUint8(4, 1); view.setUint8(5, RATE)
  view.setUint16(6, count, true); view.setUint16(8, rings, true)
  view.setUint32(10, timeCs, true)
  for (let i = 0; i < 3; i++) view.setFloat32(14 + 4 * i, start[i], true)
  for (let i = 0; i < rings; i++) view.setUint32(26 + 4 * i, splits[i], true)
  let at = 26 + 4 * rings
  view.setUint16(at, events.length, true); at += 2
  for (const [index, hand, ax, ay, az] of events) {
    view.setUint16(at, index, true); view.setUint8(at + 2, hand); at += 3
    if (hand) {
      for (const [i, v] of [[0, ax], [1, ay], [2, az]]) {
        view.setInt16(at, Math.max(-ANCHOR_MOST, Math.min(ANCHOR_MOST, Math.round(v))), true); at += 2
      }
    }
  }
  out.set(Uint8Array.from(body), at)
  return out
}

// The recording back, or null: every field is read under its own bound and
// every position rebuilt from the deltas it travelled by. A replay the
// packer could not have written does not come out of here.
export function unpackReplay(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 30) return null
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (bytes[0] !== 0x53 || bytes[1] !== 0x57 || bytes[2] !== 0x47 || bytes[3] !== 0x52) return null
  const version = view.getUint8(4), rate = view.getUint8(5)
  if (version !== 1 || rate !== RATE) return null
  const count = view.getUint16(6, true), rings = view.getUint16(8, true)
  const timeCs = view.getUint32(10, true)
  if (count < 2 || count > MOST_SAMPLES || !rings || rings > MOST_SAMPLES) return null
  const start = [0, 1, 2].map(i => view.getFloat32(14 + 4 * i, true))
  if (!start.every(Number.isFinite)) return null
  const splits = []
  if (26 + 4 * rings + 2 > bytes.length) return null
  for (let i = 0; i < rings; i++) splits.push(view.getUint32(26 + 4 * i, true))
  let at = 26 + 4 * rings
  const eventCount = view.getUint16(at, true); at += 2
  if (eventCount > MOST_EVENTS) return null
  const events = []
  for (let i = 0; i < eventCount; i++) {
    if (at + 3 > bytes.length) return null
    const index = view.getUint16(at, true), hand = view.getUint8(at + 2); at += 3
    if (index >= count || !(hand === 0 || hand === 1 || hand === 2)) return null
    if (hand) {
      if (at + 6 > bytes.length) return null
      events.push([index, hand, view.getInt16(at, true) / ANCHOR_UNITS,
        view.getInt16(at + 2, true) / ANCHOR_UNITS, view.getInt16(at + 4, true) / ANCHOR_UNITS])
      at += 6
    } else events.push([index, hand])
  }
  // The samples: centimetre deltas walked from the start, then the two
  // pose bytes. Everything the reader asks for is inside what was read.
  const xs = new Float64Array(count), ys = new Float64Array(count), zs = new Float64Array(count)
  const yaws = new Uint8Array(count), poses = new Uint8Array(count)
  let x = start[0], y = start[1], z = start[2]
  for (let i = 0; i < count; i++) {
    const read = []
    for (let k = 0; k < 3; k++) {
      const next = getVarint(view, at, bytes.length)
      if (!next) return null
      read.push(unzig(next[0]) / 100); at = next[1]
    }
    if (at + 2 > bytes.length) return null
    x += read[0]; y += read[1]; z += read[2]
    if (![x, y, z].every(Number.isFinite) || Math.abs(x) > 1e7 || Math.abs(y) > 1e7 || Math.abs(z) > 1e7) return null
    xs[i] = x; ys[i] = y; zs[i] = z
    yaws[i] = view.getUint8(at); poses[i] = view.getUint8(at + 1); at += 2
  }
  if (at !== bytes.length) return null
  if (splits.some((s, i) => s <= (splits[i-1] || 0))) return null
  return {version: 1, rate, timeCs, start, splits, count, rings,
    samples: Array.from({length: count}, (_, i) => [xs[i], ys[i], zs[i], yaws[i] / 256, poses[i]]),
    events, duration: (count - 1) / rate}
}

// A replay that travelled: the base64 text read back under the storage's
// bounds, uncompressed if it was, unpacked or nothing. The unpacker has
// already consumed the bytes to their last one, so anything that comes
// out of it is whole.
export async function readReplay(text) {
  const bytes = await unzipReplay(bytesOf(text) ?? new Uint8Array(0))
  return bytes ? unpackReplay(bytes) : null
}

// ------------------------------------------------------------- recording

// The recorder rides a run: every 1/`rate` seconds of play it takes one
// sample — where the body is, which way it faces, what it is doing and
// whether a hand holds a line — and a hitch (a slow frame that stepped
// past a boundary) fills with the pose it has now, as the replay of a
// stuttered run should read. A change of hand, or an anchor that moved
// while the same hand holds, is an event.
export function createRecorder() {
  let acc = 0, count = 0, full = false
  let lx = 0, ly = 0, lz = 0                 // the last sample taken
  let hand = 0, lastAnchor = null            // what the last event holds
  const samples = [], events = []

  function reset() {
    acc = count = 0; full = false
    lx = ly = lz = 0
    hand = 0; lastAnchor = null
    samples.length = 0; events.length = 0
  }

  function emit(x, y, z, yaw, mode, handNow, anchorNow) {
    if (full) return
    // The web's own story: a hand that takes or gives up a line, or one
    // that quietly casts again somewhere new, is worth a sample's word.
    const holding = handNow === 1 || handNow === 2
    if (holding !== !!hand || (holding && (!lastAnchor ||
        Math.abs(anchorNow[0] - lastAnchor[0]) + Math.abs(anchorNow[1] - lastAnchor[1]) +
        Math.abs(anchorNow[2] - lastAnchor[2]) > .05))) {
      if (events.length < MOST_EVENTS) {
        const at = count
        events.push(holding ? [at, handNow,
          (anchorNow[0] - x) * ANCHOR_UNITS, (anchorNow[1] - y) * ANCHOR_UNITS, (anchorNow[2] - z) * ANCHOR_UNITS]
          : [at, 0])
      }
      hand = holding ? handNow : 0
      lastAnchor = holding ? [anchorNow[0], anchorNow[1], anchorNow[2]] : null
    }
    const modeIndex = MODES.indexOf(mode)
    samples.push([x, y, z, ((yaw / (Math.PI * 2)) % 1 + 1) % 1,
      (modeIndex < 0 ? 1 : modeIndex) | (holding ? handNow << 3 : 0)])
    lx = x; ly = y; lz = z
    if (++count >= MOST_SAMPLES) full = true
  }

  return {
    reset,
    // One step of play. `anchor` is read only when a hand holds.
    step(dt, x, y, z, yaw, mode, handNow, anchorNow) {
      if (dt <= 0 || full) return
      acc += dt
      const held = (handNow === 1 || handNow === 2) && anchorNow ? anchorNow : [x, y, z]
      while (acc >= 1 / RATE && !full) {
        acc -= 1 / RATE
        emit(x, y, z, yaw, mode, handNow === 1 || handNow === 2 ? handNow : 0, held)
      }
    },
    // The run's first sample, where the run itself starts.
    begin(x, y, z, yaw, mode) {
      reset()
      emit(x, y, z, yaw, mode, 0, [x, y, z])
    },
    // The run's last sample, taken where it finished, then the whole
    // recording packed, or null when too little was taken.
    end(x, y, z, yaw, mode, handNow, anchorNow, timeCs, splits) {
      emit(x, y, z, yaw, mode, handNow === 1 || handNow === 2 ? handNow : 0,
        (handNow === 1 || handNow === 2) && anchorNow ? anchorNow : [x, y, z])
      const rec = {version: 1, rate: RATE, timeCs, splits: splits.slice(),
        start: [samples[0]?.[0] ?? 0, samples[0]?.[1] ?? 0, samples[0]?.[2] ?? 0],
        samples, events}
      return count >= 2 ? rec : null
    },
    get count() { return count },
    get last() { return [lx, ly, lz] },
    get full() { return full }}
}

// ------------------------------------------------------------ validating

// Whether a replay may stand beside the run it arrived with: its own time
// and splits are the run's own, to the hundredth; it lasts as long as the
// run did (within five seconds, for the sampling's own rounding); it
// starts where the course starts (a city's course says where; a player's
// published one does not, and its first checkpoint stands in); and no
// step of it is faster than anyone could fly. The unpacker has already
// held every bound the format itself has.
export function validateReplay(made, course, timeCs, splits) {
  if (!made || !course || made.version !== 1 || made.rate !== RATE) return false
  if (made.timeCs !== timeCs) return false
  if (!Array.isArray(splits) || splits.length !== course.rings.length) return false
  if (made.splits.length !== splits.length) return false
  for (let i = 0; i < splits.length; i++) if (made.splits[i] !== splits[i]) return false
  if (Math.abs(made.duration - timeCs / 100) > 5) return false
  const home = course.start ?? (course.rings[0] && {
    x: course.rings[0][0] ?? course.rings[0].x, y: course.rings[0][1] ?? course.rings[0].y,
    z: course.rings[0][2] ?? course.rings[0].z})
  if (home && Number.isFinite(home.x)) {
    const dx = made.start[0] - home.x, dy = made.start[1] - home.y, dz = made.start[2] - home.z
    if (Math.hypot(dx, dz) > 60 || Math.abs(dy) > 90) return false
  }
  let prev = null
  for (const [x, y, z] of made.samples) {
    if (prev && Math.hypot(x - prev[0], y - prev[1], z - prev[2]) > MOST_SPEED / RATE + .05) return false
    prev = [x, y, z]
  }
  return true
}

// -------------------------------------------------------------- playback

// The replay's runner: the recorded run, read back second by second.
// Positions come off a Catmull-Rom spline through the samples — the
// swing's arcs read smooth, not stepped — the yaw walks the shortest way
// round, the velocity is the spline's own slope, and the web's hands and
// anchors follow the events. The ghost of the run, one ask at a time.
export function createPlayer(rec) {
  if (!rec) return null
  const {samples, events, rate, timeCs} = rec
  const count = samples.length
  const xs = new Float64Array(count), ys = new Float64Array(count), zs = new Float64Array(count)
  const yaws = new Float64Array(count), poses = new Uint8Array(count)
  for (let i = 0; i < count; i++) {
    xs[i] = samples[i][0]; ys[i] = samples[i][1]; zs[i] = samples[i][2]
    yaws[i] = samples[i][3]; poses[i] = samples[i][4]
  }
  // The web's timeline: what each hand holds at each sample. The pose
  // bytes say whose turn it is; the events say where the line is tied —
  // an event's anchor rides as the offset from its own sample, read out
  // absolute once and held until the next word.
  const anchors = new Array(count).fill(null)
  let held = null, ei = 0
  for (let i = 0; i < count; i++) {
    while (ei < events.length && events[ei][0] <= i) {
      const [j, hand, ax, ay, az] = events[ei]
      held = hand ? [xs[j] + ax, ys[j] + ay, zs[j] + az] : null
      ei++
    }
    if (!(poses[i] >> 3 & 3)) held = null
    anchors[i] = poses[i] >> 3 & 3 ? held : null
  }
  const yawDelta = (a, b) => {
    let d = (b - a) % 1
    if (d > .5) d -= 1
    if (d < -.5) d += 1
    return d
  }

  function at(sec) {
    const t = sec * rate
    const done = sec >= (count - 1) / rate
    const i = Math.max(0, Math.min(count - 2, Math.floor(t)))
    const f = Math.max(0, Math.min(1, t - i))
    // The spline: one segment through two samples, its slopes read off
    // the neighbours (Catmull-Rom), so the flight keeps the shape the
    // run flew.
    const out = [0, 0, 0], vel = [0, 0, 0]
    for (const [arr, k] of [[xs, 0], [ys, 1], [zs, 2]]) {
      const p0 = arr[i], p1 = arr[i + 1]
      const m0 = i ? (p1 - arr[i - 1]) / 2 : p1 - p0
      const m1 = i + 2 < count ? (arr[i + 2] - p0) / 2 : p1 - p0
      const f2 = f * f, f3 = f2 * f
      out[k] = (2*f3 - 3*f2 + 1)*p0 + (f3 - 2*f2 + f)*m0 + (-2*f3 + 3*f2)*p1 + (f3 - f2)*m1
      vel[k] = (6*f2 - 6*f)*p0 + (3*f2 - 4*f + 1)*m0 + (-6*f2 + 6*f)*p1 + (3*f2 - 2*f)*m1
    }
    const hand = poses[i] >> 3 & 3
    const anchor = anchors[i]
    return {x: out[0], y: out[1], z: out[2],
      vx: vel[0] * rate, vy: vel[1] * rate, vz: vel[2] * rate,
      yaw: (yaws[i] + yawDelta(yaws[i], yaws[i + 1]) * f) % 1,
      mode: MODES[poses[i] & 7], hand, done,
      anchor: anchor ? {x: anchor[0], y: anchor[1], z: anchor[2]} : null,
      time: sec}
  }

  return {at,
    get duration() { return (count - 1) / rate },
    get timeCs() { return timeCs },
    get splits() { return rec.splits },
    get count() { return count }}
}
