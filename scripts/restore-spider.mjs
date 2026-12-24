// Restore the full pack set to out/people/ from the LIVE deployment's own
// bundle: fetch the served bundle, read the __PEOPLE__ map it inlines (the
// build writes one entry per out/people/*.bin, keyed by id, valued by its
// content-hash slug and block list), then recover every pack through the
// game's loadPack handshake (the same replay scripts/recover-packs.mjs
// uses) and byte-verify each against its slug. The TASM2 spider pack is
// verified separately: it is not in the live map (the seventh record
// deployed without it), so the local pack is checked against the slug the
// 2026-12-21 four-pack deploy restored to production (3b45a4be59bab7d6,
// 729 KiB — docs/build/DEPLOYMENTS.md) and probed on the live worker.
//
// Usage: node scripts/restore-spider.mjs [--force]   (--force overwrites)
import {writeFileSync, readFileSync, existsSync} from 'node:fs'
import {createHash} from 'node:crypto'

const BASE = process.env.BASE || 'https://swing.ghostcity-mp.workers.dev'
const OUT = process.env.OUT || new URL('../out/people/', import.meta.url).pathname
const FORCE = process.argv.includes('--force')
const SPIDER_SLUG = '3b45a4be59bab7d6'
const slug = bytes => createHash('sha256').update(bytes).digest('hex').slice(0, 16)

// --- the live bundle and its people map ------------------------------------
const root = await fetch(BASE + '/', {headers: {Origin: BASE, 'cache-control': 'no-store'}})
if (!root.ok) throw Error(`live root HTTP ${root.status}`)
const html = await root.text()
const bundle = html.match(/assets\/index-[\w-]+\.js/)?.[0]
if (!bundle) throw Error('No bundle reference on the served page')
console.log('live bundle:', bundle)
const js = await (await fetch(`${BASE}/${bundle}`, {headers: {Origin: BASE, 'cache-control': 'no-store'}})).text()
if (!js.includes('./scene/')) throw Error(`The fetched bundle reads wrong (${js.length} chars, no scene refs) — refetch`)
// The build inlines the map as a bare literal (the define's name is minified
// away): one "id":[{url:"./scene/<slug>-<n>",offset,length}...] per pack —
// the slug rides inside each part's URL. The scene's own parts array has no
// quoted key before it, so the regex only catches people.
const map = {}
// Keys can be quoted or bare identifiers (the minifier drops quotes on
// valid ones: gwen:[{url:...} vs "1602-spider-man":[{url:...). The map is
// inlined twice in the bundle, so parts are deduped by their offset.
const entry = /"?([\w-]+)"?:\[\{url:"\.\/scene\/([0-9a-f]{16})-\d+",offset:(\d+),length:(\d+)\}/g
for (const m of js.matchAll(entry)) {
  const id = m[1], offset = +m[3], length = +m[4]
  const held = map[id] ??= {slug: m[2], parts: []}
  if (held.parts.some(p => p.offset === offset)) continue
  held.parts.push({url: `${m[2]}-${held.parts.length}`, offset, length})
}
// Only the roster's own ids: the bundle also inlines the people registry
// ({id:"...",name:...}), and scene-ref shapes can appear beside the map.
const roster = new Set([...js.matchAll(/\{id:"([\w-]+)"/g)].map(m => m[1]))
for (const id of Object.keys(map)) if (!roster.has(id)) delete map[id]
if (!Object.keys(map).length) {
  writeFileSync('/tmp/restore-debug.js', js)
  throw Error(`The live bundle carries no people map (${js.length} chars saved to /tmp/restore-debug.js)`)
}
const ids = Object.keys(map).sort()
console.log(`live map: ${ids.length} packs`)

// --- the handshake ----------------------------------------------------------
const curve = {name: 'ECDH', namedCurve: 'P-256'}
const aes = {name: 'AES-GCM', length: 256}

async function fetchPack(id, entry) {
  const pair = await crypto.subtle.generateKey(curve, false, ['deriveKey'])
  const pub = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))
  const pieces = []
  let at = 0
  for (const part of entry.parts) {
    if (part.offset !== at) throw Error(`${id}: block offsets are not contiguous`)
    at += part.length
    const path = `/scene/${part.url}`
    const res = await fetch(BASE + path, {method: 'POST', body: pub, headers: {Origin: BASE, 'cache-control': 'no-store'}})
    if (!res.ok) throw Error(`${id} block ${path}: HTTP ${res.status}`)
    const data = new Uint8Array(await res.arrayBuffer())
    const peer = await crypto.subtle.importKey('raw', data.subarray(0, 65), curve, false, [])
    const key = await crypto.subtle.deriveKey({name: 'ECDH', public: peer}, pair.privateKey, aes, false, ['decrypt'])
    const open = {name: 'AES-GCM', iv: data.subarray(65, 77), additionalData: new TextEncoder().encode(path)}
    pieces.push(Buffer.from(await crypto.subtle.decrypt(open, key, data.subarray(77))))
  }
  return Buffer.concat(pieces)
}

// --- recover every pack the live bundle names ------------------------------
let good = 0, bad = []
for (const id of ids) {
  const entry = map[id]
  const dest = `${OUT}/${id}.bin`
  try {
    const bytes = await fetchPack(id, entry)
    const hash = slug(bytes)
    if (hash !== entry.slug) throw Error(`hash ${hash} != slug ${entry.slug}`)
    if (FORCE || !existsSync(dest) || slug(readFileSync(dest)) !== entry.slug) writeFileSync(dest, bytes)
    console.log(`${id}  ${bytes.length}B  ${hash}  ok`)
    good++
  } catch (e) { bad.push(id); console.log(`${id}  FAIL: ${e.message}`) }
}

// --- the spider pack: local bytes against the restored slug -----------------
const spiderPath = `${OUT}/spider.bin`
if (existsSync(spiderPath)) {
  const bytes = readFileSync(spiderPath)
  const hash = slug(bytes)
  const ok = hash === SPIDER_SLUG
  console.log(`spider  ${bytes.length}B  ${hash}  ${ok ? 'matches the 2026-12-21 production pack' : 'UNEXPECTED — does not match ' + SPIDER_SLUG}`)
  const pair = await crypto.subtle.generateKey(curve, false, ['deriveKey'])
  const pub = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))
  const res = await fetch(`${BASE}/scene/${SPIDER_SLUG}-0`, {method: 'POST', body: pub, headers: {Origin: BASE, 'cache-control': 'no-store'}})
  console.log(`spider on live worker: HTTP ${res.status}${res.ok ? ' (an old asset block still served)' : ''}`)
} else console.log('spider  MISSING from out/people — nothing to restore')

console.log(`\nrecovered ${good}/${ids.length}${bad.length ? ' — failed: ' + bad.join(', ') : ''}`)
