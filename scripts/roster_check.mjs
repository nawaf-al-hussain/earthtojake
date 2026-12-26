// The whole-roster count check: a deploy must never again leave the
// licensed cast behind. The 2026-12-25 sandbox rewind emptied out/people
// to nine native packs and the next deploy synced the loss to the Worker,
// deleting ~97 scene blocks from production (the eighteenth record). This
// check reads the standing pack set and the built bundle's own __PEOPLE__
// map and fails below the roster the records hold — run it before any
// deploy, and after a recovery, before trusting the build.
//
// The floor moved 2026-12-26: the owner retired alexross and both Miles
// Morales packs (miles, miles-fn) from the roster — the .obj lane gave up
// on them (docs/NATIVE-MODELS.md §10) — taking the cast 106 → 103 packs.
// The floor stays a hard number on purpose: it must fail a tree that lost
// packs it did not mean to lose, not one that made a deliberate,
// documented retirement.
//
// Usage: node scripts/roster_check.mjs [--min 103] [--bundle <path>]
import {readdirSync,existsSync,readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'

const OUT = process.env.OUT || new URL('../out/people/', import.meta.url).pathname
const EDGE = process.env.EDGE || new URL('../out/edge/', import.meta.url).pathname
const min = Number(process.argv.includes('--min') ? process.argv[process.argv.indexOf('--min')+1] : 103)
const bundleArg = process.argv.includes('--bundle') ? process.argv[process.argv.indexOf('--bundle')+1] : null

const packs = existsSync(OUT) ? readdirSync(OUT).filter(f=>f.endsWith('.bin')) : []
console.log(`out/people: ${packs.length} packs`)

let mapped = null, scene = null
if (bundleArg || existsSync(`${EDGE}/index.html`)) {
  const htmlPath = `${EDGE}/index.html`
  // The served client is the bundle the built index.html references — the
  // edge build also emits a second index-*.js (the worker entry) whose map
  // is empty, and a plain first-match over the assets directory once picked
  // that one and failed a good build (2026-12-26, the swallow/pike deploy).
  const name = bundleArg ||
    (readFileSync(htmlPath,'utf8').match(/assets\/(index-[\w-]+\.js)/)?.[1]) ||
    readdirSync(`${EDGE}/assets`).find(f=>/^index-[\w-]+\.js$/.test(f))
  const js = (await import('node:fs')).readFileSync(bundleArg || `${EDGE}/assets/${name}`,'utf8')
  // The build inlines one "id":[{url:"./scene/<slug>-<n>",...}] per pack —
  // bare or quoted keys, deduped by slug.
  const entry = /"?([\w-]+)"?:\[\{url:"\.\/scene\/([0-9a-f]{16})-\d+"/g
  const ids = new Set([...js.matchAll(entry)].map(m=>m[2]))
  mapped = ids.size
  scene = existsSync(`${EDGE}/scene`) ? readdirSync(`${EDGE}/scene`).filter(f=>/-\d+$/.test(f)).length : 0
  console.log(`bundle map: ${mapped} packs   out/edge/scene: ${scene} blocks`)
}

const failed = []
if (packs.length < min) failed.push(`out/people holds ${packs.length} packs — below the ${min} the roster carries`)
if (mapped !== null && mapped < min) failed.push(`the bundle maps ${mapped} packs — below the ${min} the roster carries`)
if (scene !== null && scene < min + 1) failed.push(`out/edge/scene holds ${scene} blocks — below the roster's ${min + 1} (packs + the city scene)`)
if (failed.length) { failed.forEach(f=>console.error('FAIL: '+f)); process.exit(1) }
console.log(`roster check PASS — ${packs.length} packs${mapped!==null?`, ${mapped} mapped, ${scene} blocks`:''}`)
