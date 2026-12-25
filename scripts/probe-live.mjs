// Probe the live worker's scene blocks through the loadPack handshake
// (src/delivery.js): POST a fresh 65-byte raw P-256 point to
// /scene/<slug>-0, same-origin Origin header; the worker answers
// 65 (server point) + 12 (iv) + encrypted block. Status 200 = held.
const BASE = process.env.BASE || 'https://swing.ghostcity-mp.workers.dev'
const curve = { name: 'ECDH', namedCurve: 'P-256' }
const targets = [
  ['spider (TASM2)', '3b45a4be59bab7d6'],
  ['roster control', process.env.CONTROL || '4e3840a7393bce25'],
]
for (const [name, slug] of targets) {
  const pair = await crypto.subtle.generateKey(curve, false, ['deriveKey'])
  const pub = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))
  const res = await fetch(`${BASE}/scene/${slug}-0`, {
    method: 'POST',
    body: pub,
    headers: { Origin: BASE, 'cache-control': 'no-store' },
  })
  const bytes = res.ok ? (await res.arrayBuffer()).byteLength : 0
  console.log(`${name}  /scene/${slug}-0  HTTP ${res.status}  ${bytes ? bytes + 'B' : ''}`)
}
