// Copy the SpiderFuser character assets into the built edge assets.
//
// The spidey mode fetches `out/spidey/*.glb` at runtime from the site root,
// but vite does not know about them (they are owner-local, gitignored), so a
// plain `vite build --mode edge` ships a site whose Spider switch 404s and
// silently falls back to the proxy capsule — the 2026-12-20 deploy lost them
// exactly this way. This step runs after the build inside `npm run edge`, so
// every future deploy carries the character.
//
// Usage: node scripts/spidey-assets.mjs   (after vite build --mode edge)

import {copyFileSync, existsSync, mkdirSync, readdirSync, statSync, unlinkSync} from 'node:fs'
import {join} from 'node:path'

const src = 'out/spidey'
const dest = join('out/edge', 'out/spidey')

if (!existsSync(src)) {
  console.error(`spidey-assets: ${src} is missing — nothing to copy; the Spider switch will 404`)
  process.exit(1)
}
if (!existsSync('out/edge')) {
  console.error('spidey-assets: out/edge is missing — run `vite build --mode edge` first')
  process.exit(1)
}
mkdirSync(dest, {recursive: true})
// The test build (out/test) serves the same site to the browser gate; the
// character ships there too, so a gate run exercises the real figure instead
// of 404ing into the proxy (the loader's honest fallback, but the 404s are
// console errors the gate counts).
const testDest = join('out/test', 'out/spidey')
if (existsSync('out/test')) mkdirSync(testDest, {recursive: true})

const files = readdirSync(src).filter(f => f.endsWith('.glb'))
if (!existsSync(join(src, 'spider-fuser-anim.glb')) || !existsSync(join(src, 'spider-fuser.glb'))) {
  console.error('spidey-assets: spider-fuser-anim.glb / spider-fuser.glb not in out/spidey')
  process.exit(1)
}
// The runtime fetches `out/spidey/spider-fuser-anim.glb` (character.js), but
// the baked anim GLB sits far over the 25 MiB per-file asset limit; the
// pruned `-web` build is what serves, under the plain name.
const web = join(src, 'spider-fuser-anim-web.glb')
if (existsSync(web)) copyFileSync(web, join(dest, 'spider-fuser-anim.glb'))
else copyFileSync(join(src, 'spider-fuser-anim.glb'), join(dest, 'spider-fuser-anim.glb'))
copyFileSync(join(src, 'spider-fuser.glb'), join(dest, 'spider-fuser.glb'))
if (existsSync('out/test')) {
  copyFileSync(existsSync(web) ? web : join(src, 'spider-fuser-anim.glb'), join(testDest, 'spider-fuser-anim.glb'))
  copyFileSync(join(src, 'spider-fuser.glb'), join(testDest, 'spider-fuser.glb'))
}
let shipped = 0
for (const f of readdirSync(dest)) {
  const size = statSync(join(dest, f)).size
  if (size > 25 * 1024 * 1024) {
    console.error(`spidey-assets: out/edge/out/spidey/${f} is ${size} B — over the 25 MiB asset limit, removing`)
    unlinkSync(join(dest, f))
    continue
  }
  shipped++
  console.log(`spidey-assets: out/edge/out/spidey/${f} ${size} B`)
}
if (shipped < 2) {
  console.error('spidey-assets: the character assets did not ship within the limit')
  process.exit(1)
}
console.log('spidey-assets: the SpiderFuser character ships with this build')
