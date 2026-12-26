// Serve the capture build statically: scene blocks are plain GETs in this
// build (__EDGE__ false, no handshake), so route them straight to disk and
// let the Worker handler answer everything else (page, assets).
import {serve} from './serve.mjs'
import {readFile} from 'node:fs/promises'

const build = process.argv[2] || 'capture'
const port = Number(process.argv[3] || 4173)
await serve(build, port, '127.0.0.1', {}, request => {
  const url = new URL(request.url)
  const m = /^\/scene\/([0-9a-f]{16}-\d+)$/.exec(url.pathname)
  if (!m || request.method !== 'GET') return null
  return readFile(new URL(`../out/${build}/scene/${m[1]}`, import.meta.url))
    .then(data => new Response(data, {headers: {'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store'}}))
    .catch(() => new Response(null, {status: 404}))
})
