// Spider-Man's hands, posed by the game instead of the pack.
//
// The exported finger channels are unusable — two-key constants baked in a
// controller convention whose curl runs the wrong way about the phalanges'
// local axes (verified in the preview, 2026-12-18: the +angles render the
// fingers inside-out) — so scripts/spider.mjs drops them, the finger bones
// ride their bind, and this layer turns them into the pose each state wants:
// a relaxed hand on the ground and in the air, a fist wherever a web is held.
// Nothing else writes these bones, so the layer sets them outright — no
// blending against a mixer, no fight. The wrist keeps its clip.
//
// The axes are read off the rig's binds, not guessed. Every phalanx chain
// points along its bones' local +X, and the knuckle row fans along the
// hand's local Z — so the curl (the tip moving toward the palm) is a turn
// about each phalanx's own local Z. The two hands are mirrored, and the
// turn that curls the left hand bends the right one backwards: the fingers'
// signs are per side. The thumb sits across the palm — its local Z is the
// palm normal, not a curl axis — so it curls about its local Y instead,
// inward, the same way on both hands. The phalanx frames also twist
// progressively toward the pinky, so the turn is per bone: the bind rest
// each bone ships with is the frame the curl is measured in.
import * as T from 'three'

const Y = new T.Vector3(0, 1, 0), Z = new T.Vector3(0, 0, 1)

// Curl magnitude in radians, by depth in the chain (0 the knuckle at the
// palm, 2 the tip) — relaxed, then the fist that holds a web line. The
// thumb lies across the palm, so its curl is gentler.
const relaxed = [.42, .3, .16], fist = [1.05, 1, .62]
const thumbRelaxed = .18, thumbFist = .55
const depthOf = name => /[0-4]$/.test(name) ? 0 : /[0-4]1$/.test(name) ? 1 : 2

// The layer. Each finger bone gets its rest quaternion (the bind the pack
// ships), its curl axis and the sign that bends it toward its own palm,
// baked once; apply() sets the bone every frame from the weight and the
// fist mix, so a reset lands the same way.
export function spiderHands(skeleton) {
  const poses = []
  for(const bone of skeleton.bones){
    if(!/^Bip001_[LR]_Finger[0-4]/.test(bone.name))continue
    const thumb = bone.name.includes('Finger0')
    const left = bone.name.includes('_L_')
    const depth = depthOf(bone.name)
    const rest = bone.quaternion.clone()
    // Left fingers curl about −local Z, right about +local Z; the thumb
    // curls about −local Y either way.
    const sign = thumb ? -1 : left ? -1 : 1
    const axis = thumb ? Y : Z
    const curl = (w, a) => rest.clone().multiply(
      new T.Quaternion().setFromAxisAngle(axis, a * w * sign))
    poses.push({
      bone, rest, curl,
      relaxedA: thumb ? thumbRelaxed : relaxed[depth],
      fistA: thumb ? thumbFist : fist[depth],
    })
  }
  if(poses.length < 30) throw Error('Spider hands: few finger bones: ' + poses.length)
  // The eased weight and the eased fist mix, held between applies.
  let weight = 0, fistMix = 0
  return {
    // mode: 'relaxed' | 'fist'; weight 1 poses the hands, 0 leaves the bind.
    apply(dt, mode, target = 1){
      const k = 1 - Math.exp(-(dt || .016) * 9)
      weight += ((target) - weight) * k
      fistMix += ((mode === 'fist' ? 1 : 0) - fistMix) * k
      const mix = Math.max(0, Math.min(1, fistMix))
      for(const p of poses){
        const a = p.relaxedA + (p.fistA - p.relaxedA) * mix
        p.bone.quaternion.copy(p.curl(weight, a))
      }
    },
    get weight(){ return weight },
  }
}
