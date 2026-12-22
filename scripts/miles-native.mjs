// Build the Miles Morales pack — now from the Fortnite source, on the
// measured-rig pipeline.
//
//   node scripts/miles-native.mjs
//
// History: this script first built out/people/miles.bin from
// extracted/miles/..._Ultimate.obj — a STATIC mesh with no skeleton at all,
// fitted with nearest-bone geometric weights. That pack shipped every defect
// the close-up lineage later fixed in the Fortnite-source pack: elongated
// hands, torn feet, a stretched skeleton — and when the character menu grew,
// that broken 92 KB pack was exposed to players under the plain
// "Miles Morales" entry, while the repairs lived only under
// "Miles (Fortnite)". Players picking Miles got the buggy mess.
//
// The repair: Miles Morales and Miles (Fortnite) are the same model now —
// this script delegates to scripts/native-from-gltf.mjs, the measured-rig
// pipeline (arm/leg/ball reseat, identity unpose for the limb chains,
// unpose threshold .12) that produced the verified 227 KiB pack. Both menu
// entries load the same fixed pack, content-addressed to one scene file.
//
// Source: the Fortnite Miles Morales GLB (rigged, skinned) — see
// scripts/native-from-gltf.mjs for the full recipe.
import {spawnSync} from 'node:child_process'

const SRC='/home/z/my-project/asset-work/miles-rig-free/source/fortnite-miles-morales.glb'
const r=spawnSync('node',['scripts/native-from-gltf.mjs',SRC,'miles'],
  {stdio:'inherit'})
process.exit(r.status??1)
