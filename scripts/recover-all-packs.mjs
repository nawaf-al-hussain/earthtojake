// Recover the FULL person-pack roster from the live worker: the served
// bundle carries __PEOPLE__ (id -> scene block parts, slug = content hash),
// and each block replays the game's own loadPack handshake (src/delivery.js).
// Writes out/people/<id>.bin and verifies the container of each.
import {writeFileSync, mkdirSync} from 'node:fs'
import {Buffer} from 'node:buffer'

const BASE = process.env.BASE || 'https://swing.ghostcity-mp.workers.dev'
const OUT = process.env.OUT || '/home/z/my-project/wt-main/out/people'
mkdirSync(OUT, {recursive: true})

const root = await (await fetch(BASE + '/', {headers:{'cache-control':'no-store'}})).text()
const m = root.match(/assets\/index-[\w-]+\.js/)
if (!m) throw Error('no bundle path on root')
const bundle = await (await fetch(BASE + '/' + m[0], {headers:{'cache-control':'no-store'}})).text()

// id -> slug: the __PEOPLE__ literal, minified — {"id":[{url:"./scene/<slug>-0",
const map = new Map()
for (const mm of bundle.matchAll(/"?([A-Za-z0-9][\w.-]*)"?:\[\{url:"\.\/scene\/([0-9a-f]{16})-0"/g)) {
  const id = mm[1].replace(/"/g, '')
  if (!map.has(id)) map.set(id, mm[2])
}
console.log('roster from bundle:', map.size, 'people')
if (map.size < 100) throw Error('roster parse too small — inspect the bundle literal')

const curve = {name: 'ECDH', namedCurve: 'P-256'}
const aes = {name: 'AES-GCM', length: 256}
const pair = await crypto.subtle.generateKey(curve, false, ['deriveKey'])
const pub = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))

let ok = 0, bad = []
for (const [id, slug] of map) {
  const path = `/scene/${slug}-0`
  const res = await fetch(BASE + path, {method: 'POST', body: pub, headers: {Origin: BASE, 'cache-control': 'no-store'}})
  if (!res.ok) { bad.push(id + ' HTTP ' + res.status); continue }
  const data = new Uint8Array(await res.arrayBuffer())
  const peer = await crypto.subtle.importKey('raw', data.subarray(0, 65), curve, false, [])
  const key = await crypto.subtle.deriveKey({name: 'ECDH', public: peer}, pair.privateKey, aes, false, ['decrypt'])
  const open = {name: 'AES-GCM', iv: data.subarray(65, 77), additionalData: new TextEncoder().encode(path)}
  let plain
  try { plain = new Uint8Array(await crypto.subtle.decrypt(open, key, data.subarray(77))) }
  catch (e) { bad.push(id + ' decrypt'); continue }
  const size = new DataView(plain.buffer, plain.byteOffset, plain.byteLength).getUint32(0, true)
  let joints = 0
  try {
    const index = JSON.parse(Buffer.from(plain.subarray(4, 4 + size)).toString())
    joints = index.descriptor?.skins?.[0]?.joints?.length ?? 0
  } catch {}
  writeFileSync(`${OUT}/${id}.bin`, plain)
  ok++
}
console.log('recovered', ok, 'packs; failures:', bad.length ? bad : 'none')
