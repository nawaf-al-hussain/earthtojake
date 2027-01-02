// The slingshot's own repertoire — three moments, each drawing from a small
// cast: the pull (the wind-up, drawn back on the lines), the release (the
// first beat off the lines) and the gain (the haul that follows). The take
// is chosen off the anchors themselves, the one thing every viewer shares,
// so the same lines give the same shapes on every screen and in the replay
// — the discipline the swing families already keep. Nothing is drawn per
// frame at random. Family 0 of each moment is the shape the slingshot
// shipped with, so the old read stays in the rotation.
import { fromAnchor } from './performance.js'
import { mix, smooth, sat, min, max, sin, PI } from './atelier.js'

// How often each family comes up. The shipped shape keeps the larger share.
const PULL_ROW = [3, 3, 2, 2]
const RELEASE_ROW = [3, 2, 2, 2]
const GAIN_ROW = [3, 2, 2]

// The pull: how she winds up on the lines. Every value is scaled by the
// draw's pull, so the pose grows out of the crouch as the wind builds.
//   dip    metres the hips sink
//   lean   metres the hips sit back off the feet
//   shift  metres the hips slide toward the low hand
//   coil   radians the chest winds away from the draw
//   head   radians the head turns back to the target
//   pitch  radians the chest tips back
//   elbow  how far a drawing arm folds instead of lying straight (0..1)
//   raise  how far the high hand lifts off its line (0..1)
//   wrist  radians the wrist rolls over the line
export const PULL = [
  // The stone: the shipped draw — leaned back, both arms straight.
  {dip:.08, lean:.24, shift:0,   coil:0,   head:0,    pitch:.30, elbow:0,   raise:0,   wrist:0},
  // The coil: folded low, the chest wound away, elbows bent as a bow is drawn.
  {dip:.16, lean:.30, shift:.05, coil:.26, head:.22,  pitch:.42, elbow:.50, raise:.04, wrist:.10},
  // The bow: side-on to the lines, one hand high on its line, one low across.
  {dip:.06, lean:.20, shift:-.07,coil:-.22,head:-.18, pitch:.22, elbow:.22, raise:.40, wrist:0},
  // The wide: chest thrown forward, both lines dragged wide, eyes up.
  {dip:.12, lean:.15, shift:0,   coil:.04, head:-.30, pitch:.10, elbow:.12, raise:.66, wrist:-.10}
]

// The take for one wind-up: which pull, which release, which gain. Read off
// the anchors' midpoint (the one line there is, when the pair is broken),
// salted into the sling's own row so the swings' draws are untouched.
export function slingDraw(at) {
  const held = at.filter(Boolean)
  if (!held.length) return {pull:0, release:0, gain:0, variation:.5}
  const mid = held.length > 1 ? held[0].clone().add(held[1]).multiplyScalar(.5) : held[0].clone()
  const shared = fromAnchor(mid, 7)
  const pick = row => {
    let n = shared()*row.reduce((a, b) => a+b, 0), i = 0
    while (i < row.length-1 && (n -= row[i]) >= 0) i++
    return i
  }
  return {pull:pick(PULL_ROW), release:pick(RELEASE_ROW), gain:pick(GAIN_ROW), variation:shared()}
}

// The flight poses, drawn over the free flight while the yank lasts: the
// release for its first beat, the gain through the haul. Each pose takes
// the beat, the velocity and the bank, sets the bones through the helpers
// it was built with, and returns the face it reads with.
export function slingPoses({spine, pelvis, leg, arm, pitch, yaw, roll}) {
  const D = PI/180
  return {
    release: [
      // The snap: the shipped uncoil, taken further — the chest punches
      // through as the arms whip back past the hips.
      function snap(beat, v, bank) {
        const h = beat.foot || 1
        const u = smooth(.02, .34, beat.age), settle = smooth(.2, .5, beat.age)
        const climb = Math.atan2(max(0, v.y), max(4, Math.hypot(v.x, v.z)))/D
        const lean = mix(62, min(76, max(14, 84-climb)), u)
        const base = roll(-11*bank+h*3*u).multiply(pitch(lean))
        const hip = base.clone().multiply(yaw(h*4*u))
        const back = base.clone().multiply(pitch(mix(30, -16+6*settle, u))).multiply(yaw(-h*7*u))
        const head = roll(-6*bank).multiply(pitch(mix(36, lean-58, u))).multiply(yaw(12*bank))
        pelvis.set(-h*.012, mix(.62, .95, u), -.05)
        spine(hip, back, head)
        leg(h, base, mix(99, -21+7*settle, u), 7, 5, mix(129, 8+10*settle, u), mix(-8, 41, u), 4)
        leg(-h, base, mix(107, -5+14*settle, u), 8, 7, mix(134, 19+25*settle, u), mix(-5, 37, u), -4)
        arm(h, mix(38, -58, u), mix(24, 16+10*settle, u), 8, mix(68, 10, u), .44-.3*settle, 12, -8)
        arm(-h, mix(30, -66, u), mix(27, 20+12*settle, u), 8, mix(75, 14, u), .44-.3*settle, 12, -9)
        return {aimX:.3*bank, aimY:.25, furrow:-.5, drag:.2*h, jolt:1.2-1.7*u}
      },
      // The spear: both arms shoot overhead into the one line, the body
      // straight as a board, the toes trailing — flung headfirst.
      function spear(beat, v, bank) {
        const h = beat.foot || 1
        const u = smooth(.02, .3, beat.age)
        const lean = mix(48, 10, u)
        const base = roll(-8*bank).multiply(pitch(lean))
        const hip = base.clone().multiply(yaw(h*2*u))
        const back = base.clone().multiply(pitch(mix(18, -10, u))).multiply(yaw(-h*4*u))
        const head = roll(-4*bank).multiply(pitch(mix(30, -14, u))).multiply(yaw(8*bank))
        pelvis.set(0, mix(.66, .97, u), -.03)
        spine(hip, back, head)
        leg(h, base, mix(84, -14, u), 6, 4, mix(110, 7, u), mix(-6, 32, u), 3)
        leg(-h, base, mix(78, -20, u), 7, 5, mix(104, 4, u), mix(-4, 29, u), -3)
        arm(h, mix(60, 166, u), mix(18, 3, u), mix(10, 2, u), mix(52, 4, u), .12, 4, -4)
        arm(-h, mix(54, 170, u), mix(20, 2, u), mix(12, 1, u), mix(56, 3, u), .12, 4, 4)
        return {aimX:.2*bank, aimY:-.32, furrow:-.34, drag:.12*h, jolt:1-1.4*u}
      },
      // The cork: a quarter turn through the yank — one shoulder leads, the
      // other sweeps back — squaring up again as the flight takes over.
      function cork(beat, v, bank) {
        const h = beat.foot || 1
        const u = smooth(.02, .4, beat.age), square = smooth(.5, .8, beat.age)
        const twist = (1-square)*sin(PI*sat(u*1.15))
        const lean = mix(54, 18, u)
        const base = roll(-h*26*twist-10*bank).multiply(yaw(-h*20*twist)).multiply(pitch(lean))
        const hip = base.clone().multiply(yaw(h*6*u))
        const back = base.clone().multiply(pitch(mix(26, -12, u))).multiply(yaw(h*10*twist))
        const head = roll(-8*bank+h*8*twist).multiply(pitch(mix(32, lean-52, u))).multiply(yaw(-h*24*twist+10*bank))
        pelvis.set(-h*.02*twist, mix(.64, .94, u), -.05)
        spine(hip, back, head)
        leg(h, base, mix(92, -16, u), 8, 5, mix(118, 10, u), mix(-6, 36, u), 4)
        leg(-h, base, mix(84, -26, u), 10, 6, mix(112, 22, u), mix(-4, 30, u), -4)
        arm(h, mix(44, 96, u), mix(20, 12, u), mix(10, 4, u), mix(60, 26, u), .3, 8, -6)
        arm(-h, mix(30, -44, u), mix(26, 42, u), mix(12, 20, u), mix(66, 30, u), .34, 8, 10)
        return {aimX:.34*h*twist+.2*bank, aimY:.22, furrow:-.42, drag:.34*h*twist, jolt:1.1-1.5*u}
      },
      // The spread: the arms fling wide to both lines and the legs
      // scissor — the X the wind-up promised, opened all at once.
      function spread(beat, v, bank) {
        const h = beat.foot || 1
        const u = smooth(.02, .32, beat.age)
        const lean = mix(50, -8, u)
        const base = roll(-9*bank+h*4*u).multiply(pitch(lean))
        const hip = base.clone().multiply(yaw(-h*3*u))
        const back = base.clone().multiply(pitch(mix(24, -18, u))).multiply(yaw(h*5*u))
        const head = roll(-5*bank).multiply(pitch(mix(34, -6, u))).multiply(yaw(-14*bank))
        pelvis.set(0, mix(.68, .98, u), -.02)
        spine(hip, back, head)
        leg(h, base, mix(88, 30, u), 9, 5, mix(112, 26, u), mix(-6, 20, u), 4)
        leg(-h, base, mix(80, -34, u), 10, 6, mix(104, 30, u), mix(-4, 26, u), -4)
        arm(h, mix(50, 52, u), mix(24, 76, u), mix(10, 30, u), mix(58, 16, u), .2, 10, -12)
        arm(-h, mix(46, 56, u), mix(26, 72, u), mix(12, 26, u), mix(62, 14, u), .2, 10, 12)
        return {aimX:.1*bank, aimY:-.12, furrow:-.28, drag:.1*h, jolt:.9-1.2*u}
      }
    ],
    gain: [
      // The streamline: the arms swept back along the ribs, the legs
      // together, the chest down the line of travel.
      function streamline(beat, v, bank) {
        const h = beat.foot || 1
        const u = smooth(.06, .3, beat.age)
        const base = roll(-7*bank).multiply(pitch(mix(30, 22, u)))
        const hip = base.clone().multiply(yaw(h*3))
        const back = base.clone().multiply(pitch(mix(14, 8, u))).multiply(yaw(-h*4))
        const head = roll(-4*bank).multiply(pitch(mix(-6, -16, u))).multiply(yaw(8*bank))
        pelvis.set(0, mix(.9, .96, u), -.03)
        spine(hip, back, head)
        leg(h, base, mix(-8, -16, u), 7, 4, mix(14, 8, u), mix(28, 36, u), 3)
        leg(-h, base, mix(-4, -12, u), 8, 5, mix(18, 10, u), mix(26, 34, u), -3)
        arm(h, mix(-30, -46, u), mix(16, 12, u), mix(8, 4, u), mix(26, 18, u), .1, 6, -8)
        arm(-h, mix(-26, -42, u), mix(18, 14, u), mix(10, 6, u), mix(30, 20, u), .1, 6, 8)
        return {aimX:.16*bank, aimY:-.2, furrow:-.3, drag:.14*h, jolt:.32}
      },
      // The tuck: knees drawn up, elbows in — gathering through the haul.
      function tuck(beat, v, bank) {
        const h = beat.foot || 1
        const u = smooth(.06, .34, beat.age)
        const base = roll(-8*bank).multiply(pitch(mix(36, 42, u)))
        const hip = base.clone().multiply(yaw(h*2))
        const back = base.clone().multiply(pitch(mix(20, 26, u)))
        const head = roll(-5*bank).multiply(pitch(mix(16, 10, u))).multiply(yaw(6*bank))
        pelvis.set(0, mix(.86, .9, u), -.06)
        spine(hip, back, head)
        leg(h, base, mix(58, 74, u), 10, 6, mix(104, 126, u), mix(16, 10, u), 4)
        leg(-h, base, mix(52, 68, u), 11, 7, mix(98, 120, u), mix(18, 12, u), -4)
        arm(h, mix(26, 38, u), mix(14, 10, u), mix(12, 8, u), mix(78, 102, u), .32, 8, -10)
        arm(-h, mix(22, 34, u), mix(16, 12, u), mix(14, 10, u), mix(72, 96, u), .32, 8, 10)
        return {aimX:.12*bank, aimY:.1, furrow:-.36, drag:.08*h, jolt:.42}
      },
      // The reach: one arm forward along the travel, the legs split long,
      // the chest up — gaining for the far roof.
      function reach(beat, v, bank) {
        const h = beat.foot || 1
        const u = smooth(.06, .3, beat.age)
        const base = roll(-6*bank).multiply(pitch(mix(2, -6, u)))
        const hip = base.clone().multiply(yaw(-h*4))
        const back = base.clone().multiply(pitch(mix(-4, -10, u))).multiply(yaw(h*6))
        const head = roll(-4*bank).multiply(pitch(mix(-14, -22, u))).multiply(yaw(-6*bank))
        pelvis.set(0, mix(.92, .97, u), 0)
        spine(hip, back, head)
        leg(h, base, mix(40, 58, u), 8, 5, mix(30, 18, u), mix(22, 14, u), 3)
        leg(-h, base, mix(-28, -44, u), 9, 6, mix(24, 14, u), mix(30, 22, u), -3)
        arm(h, mix(120, 158, u), mix(8, 4, u), mix(6, 2, u), mix(20, 8, u), .1, 4, -4)
        arm(-h, mix(-24, -38, u), mix(22, 30, u), mix(10, 16, u), mix(24, 16, u), .12, 6, 10)
        return {aimX:.1*bank, aimY:-.3, furrow:-.32, drag:.1*h, jolt:.5}
      }
    ]
  }
}
