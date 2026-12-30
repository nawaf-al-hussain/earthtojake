// Read the baked spider pack (out/people/spider.bin) as a glTF-transform
// document. The pack is [u32 len][index json][BIN data]; the index JSON's
// `descriptor` is the glTF JSON. Reassembles a real GLB (header + JSON chunk
// + BIN chunk) so NodeIO can parse and meshopt-decode it.
import {readFile} from 'node:fs/promises'
import {NodeIO} from '@gltf-transform/core'
import {ALL_EXTENSIONS} from '@gltf-transform/extensions'
import {MeshoptEncoder,MeshoptDecoder} from 'meshoptimizer'

export async function readSpiderPack(path='out/people/spider.bin'){
  await Promise.all([MeshoptEncoder.ready,MeshoptDecoder.ready])
  const pack=await readFile(path)
  const size=pack.readUInt32LE(0)
  const index=JSON.parse(pack.subarray(4,4+size).toString())
  const descriptor=JSON.stringify(index.descriptor)
  const bin=pack.subarray(4+size)
  // GLB: 12-byte header (magic, version, total), JSON chunk (8-byte header +
  // data, 4-aligned), BIN chunk (8-byte header + data, 4-aligned).
  const pad=n=>(4-n%4)%4
  const jsonPad=pad(descriptor.length),binPad=pad(bin.length)
  const total=12+8+descriptor.length+jsonPad+8+bin.length+binPad
  const glb=Buffer.alloc(total)
  glb.writeUInt32LE(0x46546C67,0)          // 'glTF'
  glb.writeUInt32LE(2,4)
  glb.writeUInt32LE(total,8)
  glb.writeUInt32LE(descriptor.length+jsonPad,12)
  glb.writeUInt32LE(0x4E4F534A,16)         // 'JSON'
  glb.write(descriptor,20)
  if(jsonPad)glb.fill(0x20,20+descriptor.length,20+descriptor.length+jsonPad)
  const binHeader=20+descriptor.length+jsonPad
  glb.writeUInt32LE(bin.length+binPad,binHeader)
  glb.writeUInt32LE(0x004E4942,binHeader+4) // 'BIN\0'
  bin.copy(glb,binHeader+8)
  const io=new NodeIO().registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder})
  const doc=await io.readBinary(glb)
  return {doc,index,pack}
}
