// Read-only probe: do the RETIRED packs' scene blocks still answer on the
// live worker?  The worker's scene() validates the ephemeral P-256 key
// first (400 on a bad key), then fetches the block from the deployment's
// asset manifest — 200 = the block ships in the current deployment,
// 404 = the asset manifest no longer carries it.  Same handshake as
// scripts/probe-live.mjs (src/delivery.js loadPack).
const BASE = process.env.BASE || 'https://swing.ghostcity-mp.workers.dev'
const curve = { name: 'ECDH', namedCurve: 'P-256' }
const targets = [
  ['alexross surgered (24th rec)', '55fb2757daeb32f8'],
  ['alexross old (2026-12-21)', '9415538487cb7b59'],
  ['miles', 'cdba259616c11411'],
  ['miles-fn', 'abda2da99b25da62'],
  // controls: packs that MUST answer (kept cast)
  ['CONTROL spider (TASM2)', process.env.CONTROL_SPIDER || '3b45a4be59bab7d6'],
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
  console.log(`${name.padEnd(30)} /scene/${slug}-0  HTTP ${res.status}  ${bytes ? bytes + 'B' : ''}`)
}
