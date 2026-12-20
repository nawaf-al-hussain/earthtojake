#!/usr/bin/env node
// Extract the GLTF (JSON + bin) embedded in the Biped-rig spider pack so
// scripts/spider-native.mjs can re-rig it. Usage: node scripts/extract_spider_gltf.mjs
import {readFileSync, writeFileSync, mkdirSync} from 'node:fs'

const packPath = 'out/people/spider.bin'
const outDir = '/tmp/spider-restore'
const b = readFileSync(packPath)
const size = new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(0, true)
const index = JSON.parse(b.subarray(4, 4 + size).toString())
const bin = b.subarray(4 + size)
const d = index.descriptor
console.log('paintings:', JSON.stringify(index.paintings), 'bin bytes:', bin.length)
mkdirSync(outDir, {recursive: true})
// Only the real buffer becomes external; a meshopt-compression buffer is
// virtual — its data lives inside the real one, so it keeps no uri.
const buffers = d.buffers.map(buf => buf.extensions?.EXT_meshopt_compression ? buf : {uri: 'spiderman.bin'})
d.buffers = buffers
writeFileSync(`${outDir}/spiderman-animations.gltf`, JSON.stringify(d))
bin.forEach ? null : null
writeFileSync(`${outDir}/spiderman.bin`, bin)
// Report joints + animations + images for the re-rig sanity checks.
const jn = d.skins?.[0]?.joints?.map(i => d.nodes[i].name) ?? []
console.log('skin joints (' + jn.length + '):', jn.join(', '))
console.log('animations:', (d.animations ?? []).map(a => a.name).join(', ') || 'none')
console.log('images:', (d.images ?? []).map(i => i.mimeType).join(', ') || 'none')
console.log('nodes with mesh:', d.nodes?.filter(n => n.mesh !== undefined).map(n => n.name).join(', '))
console.log('scenes:', JSON.stringify(d.scenes))
console.log('written:', outDir + '/spiderman-animations.gltf + spiderman.bin')
