// Recover owner-lost pack bytes from the live worker by replaying the
// game's own loadPack handshake (src/delivery.js): POST a fresh 65-byte
// raw P256 point to /scene/<slug>-0, read 65 (server point) + 12 (iv) +
// ciphertext, AES-GCM with the raw ECDH shared x-coordinate key,
// AAD = the block path. Blocks land in out/people/<id>.bin.
import {writeFileSync, existsSync} from 'node:fs'
import {Buffer} from 'node:buffer'

const BASE = process.env.BASE || 'https://swing.ghostcity-mp.workers.dev'
const OUT = process.env.OUT || '/home/z/my-project/earthtojake/out/people'
// The nine-pack roster's known content-hash slugs (docs/build/DEPLOYMENTS.md).
const KNOWN = {
  'abda2da99b25da62': 'miles-fn',
  '12642b1b60fc7015': 'tam',
  '11152ebb2f00eef9': 'nia',
}

const curve = {name: 'ECDH', namedCurve: 'P-256'}
const aes = {name: 'AES-GCM', length: 256}
const pair = await crypto.subtle.generateKey(curve, false, ['deriveKey'])
const pub = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))

for (const [slug, id] of Object.entries(KNOWN)) {
  const path = `/scene/${slug}-0`
  const res = await fetch(BASE + path, {method: 'POST', body: pub, headers: {Origin: BASE, 'cache-control': 'no-store'}})
  if (!res.ok) { console.log(`${id} (${slug})  HTTP ${res.status} — not recoverable`); continue }
  const data = new Uint8Array(await res.arrayBuffer())
  const peer = await crypto.subtle.importKey('raw', data.subarray(0, 65), curve, false, [])
  const key = await crypto.subtle.deriveKey({name: 'ECDH', public: peer}, pair.privateKey, aes, false, ['decrypt'])
  const open = {name: 'AES-GCM', iv: data.subarray(65, 77), additionalData: new TextEncoder().encode(path)}
  const plain = new Uint8Array(await crypto.subtle.decrypt(open, key, data.subarray(77)))
  // people-pack container: 4B header (index length LE) + JSON index + bin
  const size = new DataView(plain.buffer, plain.byteOffset, plain.byteLength).getUint32(0, true)
  const index = JSON.parse(Buffer.from(plain.subarray(4, 4 + size)).toString())
  const ok = index.descriptor?.skins?.length === 1 || index.descriptor?.meshes?.length === 1
  const dest = `${OUT}/${id}.bin`
  if (!existsSync(dest)) writeFileSync(dest, plain)
  console.log(`${id}  ${plain.length}B  container ${ok ? 'ok' : 'UNEXPECTED'}  joints ${index.descriptor?.skins?.[0]?.joints?.length}  -> ${dest}`)
}
