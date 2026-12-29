// Fetch the TASM2 spider pack from the live worker by its production slug
// (3b45a4be59bab7d6, the 2026-12-21 four-pack deploy), through the same
// ECDH+AES-GCM handshake restore-spider.mjs uses. Writes out/people/spider.bin
// only when the byte hash matches the slug.
import {writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'

const BASE = process.env.BASE || 'https://swing.ghostcity-mp.workers.dev'
const SLUG = '3b45a4be59bab7d6'
const slug = bytes => createHash('sha256').update(bytes).digest('hex').slice(0, 16)
const curve = {name: 'ECDH', namedCurve: 'P-256'}
const aes = {name: 'AES-GCM', length: 256}

const pair = await crypto.subtle.generateKey(curve, false, ['deriveKey'])
const pub = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))
const pieces = []
for (let n = 0; ; n++) {
  const path = `/scene/${SLUG}-${n}`
  const res = await fetch(BASE + path, {method: 'POST', body: pub, headers: {Origin: BASE, 'cache-control': 'no-store'}})
  if (res.status === 404) { if (n === 0) throw Error('slug block not served'); break }
  if (!res.ok) throw Error(`HTTP ${res.status} on ${path}`)
  const data = new Uint8Array(await res.arrayBuffer())
  const peer = await crypto.subtle.importKey('raw', data.subarray(0, 65), curve, false, [])
  const key = await crypto.subtle.deriveKey({name: 'ECDH', public: peer}, pair.privateKey, aes, false, ['decrypt'])
  const open = {name: 'AES-GCM', iv: data.subarray(65, 77), additionalData: new TextEncoder().encode(path)}
  pieces.push(Buffer.from(await crypto.subtle.decrypt(open, key, data.subarray(77))))
  console.log(`block ${n}: ${pieces.at(-1).length}B`)
}
const bytes = Buffer.concat(pieces)
const hash = slug(bytes)
if (hash !== SLUG) throw Error(`hash mismatch: ${hash} != ${SLUG}`)
writeFileSync('out/people/spider.bin', bytes)
console.log(`spider.bin restored: ${bytes.length}B, hash verified`)
