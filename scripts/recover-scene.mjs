// Recover the scene pack (out/pack.bin) from the LIVE deployment's own
// bundle. The build inlines the scene's parts array unkeyed — the first
// `[{url:"./scene/<slug>-0",offset,length}...]` array in the bundle, ahead
// of the people map — and the scene block serves over the same loadPack
// handshake as the people packs. Byte-verify against the array's own slug,
// then against the approved scene slug recorded in docs/build/DEPLOYMENTS.md.
// Usage: node scripts/recover-scene.mjs [--force]
import {writeFileSync, readFileSync, existsSync} from 'node:fs'
import {createHash} from 'node:crypto'

const BASE = process.env.BASE || 'https://swing.ghostcity-mp.workers.dev'
const OUT = process.env.OUT || new URL('../out/pack.bin', import.meta.url).pathname
const FORCE = process.argv.includes('--force')
const APPROVED = 'e3816ec4da9bec41' // the approved scene slug (DEPLOYMENTS.md)
const slug = bytes => createHash('sha256').update(bytes).digest('hex').slice(0, 16)

const root = await fetch(BASE + '/', {headers: {Origin: BASE, 'cache-control': 'no-store'}})
if (!root.ok) throw Error(`live root HTTP ${root.status}`)
const html = await root.text()
const bundle = html.match(/assets\/index-[\w-]+\.js/)?.[0]
if (!bundle) throw Error('No bundle reference on the served page')
console.log('live bundle:', bundle)
const js = await (await fetch(`${BASE}/${bundle}`, {headers: {Origin: BASE, 'cache-control': 'no-store'}})).text()

// The scene parts array is UNKEYED — the people map's arrays each follow
// a `"name":` or bare `name:` key; the scene's follows `]},<var>=` (the
// map's close). Take the first occurrence whose preceding context does not
// end in a key colon, preferring one that matches the approved slug.
let open = -1
for (const m of js.matchAll(/\[\{url:"\.\/scene\//g)) {
  const before = js.slice(Math.max(0, m.index - 12), m.index)
  if (/[:,]\s*$/.test(before) || /"$/.test(before)) continue
  if (open < 0) open = m.index
  if (js.slice(m.index, m.index + 22).includes(APPROVED)) { open = m.index; break }
}
if (open < 0) throw Error('No scene parts array found in the bundle')
// Walk to the matching closing bracket of the array.
let depth = 0, end = -1
for (let i = open; i < js.length; i++) {
  if (js[i] === '[') depth++
  else if (js[i] === ']') { depth--; if (!depth) { end = i; break } }
}
if (end < 0) throw Error('Unbalanced scene parts array')
const arr = js.slice(open, end + 1)
const entry = /\{url:"\.\/scene\/([0-9a-f]{16})-(\d+)",offset:(\d+),length:(\d+)\}/g
const parts = []
for (const m of arr.matchAll(entry)) {
  const n = +m[2]
  if (n !== parts.length) throw Error(`Unexpected part index ${n} (wanted ${parts.length})`)
  parts.push({slug: m[1], url: `${m[1]}-${n}`, offset: +m[3], length: +m[4]})
}
if (!parts.length) throw Error('Scene parts array parsed empty')
console.log(`scene: ${parts.length} part(s), slug ${parts[0].slug}`)

const curve = {name: 'ECDH', namedCurve: 'P-256'}
const aes = {name: 'AES-GCM', length: 256}
const pair = await crypto.subtle.generateKey(curve, false, ['deriveKey'])
const pub = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))
const pieces = []
let at = 0
for (const part of parts) {
  if (part.offset !== at) throw Error('scene block offsets are not contiguous')
  at += part.length
  const path = `/scene/${part.url}`
  const res = await fetch(BASE + path, {method: 'POST', body: pub, headers: {Origin: BASE, 'cache-control': 'no-store'}})
  if (!res.ok) throw Error(`scene block ${path}: HTTP ${res.status}`)
  const data = new Uint8Array(await res.arrayBuffer())
  const peer = await crypto.subtle.importKey('raw', data.subarray(0, 65), curve, false, [])
  const key = await crypto.subtle.deriveKey({name: 'ECDH', public: peer}, pair.privateKey, aes, false, ['decrypt'])
  const open2 = {name: 'AES-GCM', iv: data.subarray(65, 77), additionalData: new TextEncoder().encode(path)}
  pieces.push(Buffer.from(await crypto.subtle.decrypt(open2, key, data.subarray(77))))
}
const bytes = Buffer.concat(pieces)
const hash = slug(bytes)
if (hash !== parts[0].slug) throw Error(`hash ${hash} != slug ${parts[0].slug}`)
console.log(`scene pack: ${bytes.length} B, slug ${hash}${hash === APPROVED ? ' (matches the approved scene)' : ' (DIFFERS from the approved scene!)'}`)
if (FORCE || !existsSync(OUT) || slug(readFileSync(OUT)) !== hash) writeFileSync(OUT, bytes)
console.log('wrote', OUT)
