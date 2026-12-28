// The ghost replay's own contracts (game/replay.js): the SWGR1 bytes round
// trip, a packed replay reads back whole or not at all, the player rides
// the recorded flight the way it flew, and a replay that disagrees with
// the run it arrived with — or that no one could have flown — stands
// nowhere.
import test from 'node:test'
import assert from 'node:assert/strict'
import {RATE, MOST_SAMPLES, MOST_EVENTS, MOST_BYTES, MOST_BASE64, MODES,
  createRecorder, packReplay, unpackReplay, readReplay, bytesOf, toBase64, fromBase64,
  zipReplay, unzipReplay, validateReplay, createPlayer} from '../src/game/replay.js'

// The course, as validateReplay reads it: the summit loop's own start and
// eight checkpoints. Splits are cumulative hundredths, one per ring.
const course = {start: {x: 94, y: 460, z: 294}, rings: [{}, {}, {}, {}, {}, {}, {}, {}]}
const splitsOf = (rings, timeCs) => Array.from({length: rings}, (_, i) => Math.round((i + 1) * timeCs / rings))

// A flight the recorder takes: out of the start and along, a cast at the
// third step, a recast while the hand holds, a release, and back on the
// ground. A step of 1/60 s moves 1.2 m along and 0.4 m across — no step
// of the sampled flight reads faster than a swing flies.
function flew(steps = 40, timeCs = 70) {
  const rec = createRecorder()
  let x = course.start.x, y = course.start.y, z = course.start.z
  rec.begin(x, y, z, 0, 'ground')
  let yaw = 0, hand = 0, anchor = null
  for (let i = 1; i <= steps; i++) {
    x += 1.2; z += .4; y += i < steps - 4 ? .18 : -1.1
    yaw += .05
    if (i === 3) { hand = 1; anchor = [x, y + 40, z] }
    if (i === 17) { anchor = [x, y + 60, z + 5] }
    if (i === 30) { hand = 0; anchor = null }
    rec.step(1 / 60, x, y, z, yaw, i < 3 || i >= 30 ? 'ground' : 'swing', hand, anchor)
  }
  const [lx, ly, lz] = rec.last
  rec.packed = rec.end(lx, ly, lz, yaw, 'ground', 0, null, timeCs, splitsOf(8, timeCs))
  return rec
}

test('the recorder: fixed-rate samples, hitches filled, the web told apart',()=>{
  // Forty steps of 1/60 s: boundaries at .1 through .6 — begin, six
  // boundaries, the end's own sample: eight.
  const rec = flew(40, 8000)
  assert.equal(rec.count, 8, 'begin took one, a boundary each tenth, the end one')
  const made = unpackReplay(packReplay(rec.packed))
  assert.ok(made, 'the recording packs')
  assert.equal(made.samples.length, 8)
  // The mode rides the pose byte, the hand with it.
  assert.equal(MODES[made.samples[3][4] & 7], 'swing', 'the swing is what was flown')
  assert.equal(made.samples[3][4] >> 3 & 3, 1, 'the left hand holds from the cast')
  assert.equal(made.samples[7][4] >> 3 & 3, 0, 'the release is on the record')
  // The events: the cast at the first boundary past the third step, the
  // recast at the third boundary, the release at the fifth.
  assert.deepEqual(made.events.map(e => [e[0], e[1]]), [[1, 1], [3, 1], [5, 0]], 'cast, recast, release')
  assert.ok(Math.abs(made.events[0][3] - 40) < 1, 'the anchor rides as the offset it is')
  assert.ok(Math.abs(made.events[1][3] - 60) < 1, 'the recast names its own anchor')
})

test('the bytes round trip: gzip, base64, back — whole and byte-stable',async()=>{
  const rec = flew(60, 8000)
  const bytes = packReplay(rec.packed)
  assert.ok(bytes && bytes.length > 30, 'the packer wrote a replay')
  assert.deepEqual(Array.from(bytes.slice(0, 4)), [0x53, 0x57, 0x47, 0x52], 'the mark reads SWGR')
  assert.deepEqual(Array.from(packReplay(flew(60, 8000).packed)), Array.from(bytes), 'the same flight packs to the same bytes')
  const zipped = await zipReplay(bytes)
  const text = toBase64(zipped)
  assert.ok(text.length <= MOST_BASE64, 'a real flight rides in the storage bound')
  const made = unpackReplay(await unzipReplay(fromBase64(text)))
  assert.ok(made, 'the travelled replay unpacks')
  assert.equal(made.timeCs, 8000)
  assert.equal(made.rate, RATE)
  assert.equal(made.splits.length, 8)
  assert.equal(made.samples.length, rec.packed.samples.length)
  for (let i = 0; i < rec.packed.samples.length; i++)
    for (let k = 0; k < 3; k++)
      assert.ok(Math.abs(made.samples[i][k] - rec.packed.samples[i][k]) < .011,
        `sample ${i} came back where it went up (${k})`)
  // The read-back, as the leaderboard serves one.
  const served = await readReplay(text)
  assert.ok(served, 'the served replay reads')
  assert.equal(served.timeCs, 8000)
  // Uncompressed rides too: the format is read either way.
  assert.ok(await readReplay(toBase64(bytes)), 'the bare bytes read as well')
})

test('the player: the flight reads back smooth, the web with it',async()=>{
  const rec = flew(40, 8000)
  const made = unpackReplay(packReplay(rec.packed))
  const ghost = createPlayer(made)
  assert.equal(ghost.timeCs, 8000)
  assert.equal(ghost.splits.length, 8)
  // Sample times land on the samples themselves, the first on the start.
  const first = ghost.at(0)
  assert.ok(Math.abs(first.x - course.start.x) < .01 && Math.abs(first.z - course.start.z) < .01, 'it starts where the run started')
  const mid = ghost.at(.3)
  assert.ok(Math.abs(mid.x - made.samples[3][0]) < .01 && Math.abs(mid.z - made.samples[3][2]) < .01, 'a sample time reads that sample')
  // Between samples the spline carries the flight — onwards, never back.
  const between = ghost.at(.35)
  assert.ok(between.x > made.samples[3][0] && between.x < made.samples[4][0], 'halfway reads between the samples')
  assert.ok(!between.done, 'not done mid-flight')
  // The velocity points the way the flight goes, in metres a second: a
  // step moves 1.2 m in 1/60 s, so the x speed reads about 72.
  assert.ok(between.vx > 36 && between.vx < 108, 'the x speed reads the stride')
  assert.ok(between.vz > 12 - 8 && between.vz < 24 + 8, 'the drift across reads too')
  // The yaw walks its shortest way round, and a turn is a turn.
  const five = ghost.at(.5)
  assert.ok(Math.abs(five.yaw - made.samples[5][3]) < .005, 'the yaw arrives where the run looked')
  // The web: the hand from the cast to the release, the anchors with it —
  // each tied where its own cast tied it.
  assert.equal(ghost.at(.05).hand, 0, 'no hand before the cast')
  const held = ghost.at(.25)
  assert.equal(held.hand, 1, 'the cast hand holds')
  assert.ok(held.anchor && Math.abs(held.anchor.y - (made.samples[1][1] + made.events[0][3])) < .02,
    'the anchor stands where the cast tied it, above the runner')
  assert.ok(held.anchor.y > held.y, 'the line runs up to it')
  const recast = ghost.at(.3)
  assert.ok(recast.anchor && Math.abs(recast.anchor.y - (made.samples[3][1] + made.events[1][3])) < .02,
    'the recast anchor is the newer line')
  assert.equal(ghost.at(.55).hand, 0, 'the release lets go')
  assert.equal(ghost.at(.55).anchor, null, 'and nothing is held')
  // Past the end: the last pose, done.
  const over = ghost.at(1e6)
  assert.ok(over.done, 'the flight ends')
  assert.equal(over.hand, 0)
  assert.ok(Math.abs(over.x - made.samples[7][0]) < .01, 'it holds where it landed')
})

test('the bounds: nothing too long, too heavy or too fast stands',async()=>{
  // A replay longer than the cap does not pack.
  const long = {version: 1, rate: RATE, timeCs: 1e6,
    start: [0, 0, 0], splits: [1],
    samples: Array.from({length: MOST_SAMPLES + 1}, (_, i) => [i, 0, 0, 0, 0]),
    events: []}
  assert.equal(packReplay(long), null, 'six minutes and a sample is no replay')
  // More events than the cap does not pack.
  const chatty = {version: 1, rate: RATE, timeCs: 1e6, start: [0, 0, 0], splits: [1],
    samples: [[0, 0, 0, 0, 0], [1, 0, 0, 0, 0]], events: Array.from({length: MOST_EVENTS + 1}, () => [0, 0])}
  assert.equal(packReplay(chatty), null, 'no replay holds that many casts')
  // A byte-bomb does not read: the text and the bytes are bounded.
  assert.equal(bytesOf(toBase64(new Uint8Array(MOST_BYTES + 1))), null, 'too many bytes is not a replay')
  assert.equal(bytesOf('x'.repeat(MOST_BASE64 + 1)), null, 'too long a text is not a replay')
  assert.equal(bytesOf('not base64!!'), null, 'junk is not a replay')
  // Truncated and overrun bytes unpack to nothing, not to a pose.
  const bytes = packReplay(flew(40, 8000).packed)
  assert.equal(unpackReplay(bytes.slice(0, 40)), null, 'a cut replay is not a replay')
  const grown = new Uint8Array(bytes.length + 1)
  grown.set(bytes); grown[bytes.length] = 7
  assert.equal(unpackReplay(grown), null, 'an overrun replay is not a replay')
  assert.equal(unpackReplay(new Uint8Array(30)), null, 'no mark, no replay')
})

test('the validation: a replay stands only beside the run it flew',async()=>{
  // A flight that starts on the summit roof and lasts exactly as its own
  // time says: eight samples, seven tenths of a second.
  const rec = flew(40, 70)
  const made = unpackReplay(packReplay(rec.packed))
  const splits = splitsOf(8, 70)
  assert.ok(made, 'the home flight packs')
  assert.equal(validateReplay(made, course, 70, splits), true, 'its own run takes it')
  // Every disagreement is refused: time, splits, length, start.
  assert.equal(validateReplay(made, course, 71, splits), false, 'not its own time')
  assert.equal(validateReplay(made, course, 70, splits.slice(0, 7)), false, 'not the course rings')
  assert.equal(validateReplay(made, course, 70, splits.map((s, i) => i === 3 ? s + 1 : s)), false, 'not its own splits')
  assert.equal(validateReplay(made, {start: {x: 5000, y: 0, z: 0}, rings: course.rings}, 70, splits),
    false, 'not from the course start')
  assert.equal(validateReplay(made, {rings: course.rings}, 70, splits), true,
    'a course that says no start takes its first checkpoint as home')
  assert.equal(validateReplay(null, course, 70, splits), false, 'no replay, no race')
  // A replay that lasts nothing like its run is refused.
  assert.equal(validateReplay({...made, timeCs: 30000}, course, 30000, splitsOf(8, 30000)),
    false, 'five seconds off its own length is a lie')
  // A step faster than anyone flies fails the validation, not the format.
  const warped = {...made, samples: made.samples.map(([x, y, z, yaw, pose], i) =>
    [x + (i === 5 ? 24.05 : 0), y, z, yaw, pose])}
  assert.equal(validateReplay(warped, course, 70, splits), false, 'a teleport is not a flight')
  assert.equal(validateReplay({...made, rate: 12}, course, 70, splits), false, 'not this game\'s rate')
})

test('the recorder alone: hitches fill with the pose it has, the caps hold',()=>{
  const rec = createRecorder()
  rec.begin(0, 0, 0, 0, 'ground')
  // One slow frame of half a second fills the boundaries it stepped past.
  rec.step(.5, 30, 0, 0, .2, 'air', 0, null)
  assert.equal(rec.count, 6, 'begin, then five boundaries — the same pose filled in')
  const made = unpackReplay(packReplay(rec.end(30, 0, 0, .2, 'air', 0, null, 600, [600])))
  assert.equal(Math.hypot(made.samples[1][0] - made.samples[2][0], made.samples[1][1] - made.samples[2][1]), 0,
    'the filled boundaries hold the pose')
  assert.ok(Math.abs(made.samples[2][0] - 30) < .01, 'the flight arrives where it flew')
  // The sample cap: a recorder that filled stops taking, and says so.
  const full = createRecorder()
  full.begin(0, 0, 0, 0, 'ground')
  for (let i = 0; i < MOST_SAMPLES * 2; i++) full.step(1 / RATE, i, 0, 0, 0, 'air', 0, null)
  assert.ok(full.full, 'the recorder knows it is full')
  assert.equal(full.count, MOST_SAMPLES, 'and holds no more than the cap')
})
