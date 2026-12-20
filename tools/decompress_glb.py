#!/usr/bin/env python3
"""Decompress the meshopt streams of the extracted scene.glb in Node and emit an
extension-free GLB that loads with plain GLTFLoader."""
import struct, json, os, subprocess, sys

A = "/home/z/my-project/work/25d-analysis/assets/scene/gltf-clean/scene.glb"
OUT = "/home/z/my-project/work/repo-earthtojake/prototype/public/scene.glb"
EXTRACTED = "/home/z/my-project/work/repo-earthtojake/extracted/scene-uncompressed.glb"

NODE = r"""
import { MeshoptDecoder } from '/tmp/mo/node_modules/meshoptimizer/meshopt_decoder.mjs';
import fs from 'fs';
const src = process.argv[2];
const dst = process.argv[3];
const glb = fs.readFileSync(src);
const dv = new DataView(glb.buffer, glb.byteOffset);
const jsonLen = dv.getUint32(12, true);
const gl = JSON.parse(new TextDecoder().decode(new Uint8Array(glb.buffer, 20, jsonLen)));
const binOff = 20 + jsonLen + 8;
const binLen = dv.getUint32(20 + jsonLen, true);
const bin = new Uint8Array(glb.buffer, binOff, binLen);
await MeshoptDecoder.ready;
// buffer 0 = [jpeg atlas][compressed streams]; rebuild all views uncompressed
const views = gl.bufferViews;
const img = views[0];
let cum = 0;
const fallbackChunks = [];
for (let i = 1; i < views.length; i++) {
  const v = views[i];
  const ext = v.extensions.EXT_meshopt_compression;
  const comp = bin.subarray(v.byteOffset, v.byteOffset + v.byteLength);
  const stride = v.byteStride;
  const size = ext.count * stride;
  const target = new Uint8Array(size);
  if (ext.mode === 'TRIANGLES') MeshoptDecoder.decodeIndexBuffer(target, ext.count, stride, comp);
  else MeshoptDecoder.decodeVertexBuffer(target, ext.count, stride, comp, ext.filter || undefined);
  fallbackChunks.push({ off: cum, data: target, size });
  cum += size;
}
const uncompressed = new Uint8Array(cum);
for (const c of fallbackChunks) uncompressed.set(c.data, c.off);
// assemble new bin: image + uncompressed
const imgBytes = bin.subarray(0, img.byteLength);
const imgPad = (4 - (img.byteLength % 4)) % 4;
const total = img.byteLength + imgPad + uncompressed.byteLength;
const newBin = new Uint8Array(total + ((4 - (total % 4)) % 4));
newBin.set(imgBytes, 0);
newBin.set(uncompressed, img.byteLength + imgPad);
// rewrite views: view0 unchanged; others at cumulative uncompressed offsets after the image
const IMG_END = img.byteLength + imgPad;
const newViews = [ { buffer: 0, byteOffset: 0, byteLength: img.byteLength } ];
fallbackChunks.forEach((c, i) => {
  newViews.push({ buffer: 0, byteOffset: IMG_END + c.off, byteLength: c.size });
});
const g2 = { ...gl, bufferViews: newViews, buffers: [{ byteLength: newBin.byteLength }] };
g2.extensionsUsed = (gl.extensionsUsed || []).filter(e => e !== 'EXT_meshopt_compression');
g2.extensionsRequired = (gl.extensionsRequired || []).filter(e => e !== 'EXT_meshopt_compression');
const jsonBytes = new TextEncoder().encode(JSON.stringify(g2));
const jp = (4 - (jsonBytes.length % 4)) % 4;
const jbuf = new Uint8Array(jsonBytes.length + jp); jbuf.fill(0x20); jbuf.set(jsonBytes); // pad with spaces (valid JSON whitespace)
const bp = (4 - (newBin.byteLength % 4)) % 4;
const totalGlb = 12 + 8 + jbuf.byteLength + 8 + newBin.byteLength + bp;
const glbOut = new Uint8Array(totalGlb);
const dv2 = new DataView(glbOut.buffer);
dv2.setUint8(0, 0x67); dv2.setUint8(1, 0x6c); dv2.setUint8(2, 0x54); dv2.setUint8(3, 0x46); // glTF
dv2.setUint32(4, 2, true); dv2.setUint32(8, totalGlb, true);
dv2.setUint32(12, jbuf.byteLength, true); dv2.setUint8(16, 0x4a); dv2.setUint8(17, 0x53); dv2.setUint8(18, 0x4f); dv2.setUint8(19, 0x4e); // JSON
jbuf && glbOut.set(jbuf, 20);
dv2.setUint32(20 + jbuf.byteLength, newBin.byteLength + bp, true);
glbOut.set([0x42, 0x49, 0x4e, 0x00], 20 + jbuf.byteLength + 4);
glbOut.set(newBin, 20 + jbuf.byteLength + 8);
fs.writeFileSync(dst, glbOut);
console.log('written', dst, totalGlb, 'bytes; views:', newViews.length, 'uncomp:', uncompressed.byteLength);
"""

script = "/tmp/decompress_glb.mjs"
with open(script, "w") as f:
    f.write(NODE)

os.makedirs(os.path.dirname(OUT), exist_ok=True)
r = subprocess.run(["node", script, A, OUT], capture_output=True, text=True)
print(r.stdout, r.stderr)
if r.returncode != 0:
    sys.exit(1)

# copy to extracted/ for the repo as well
import shutil
shutil.copy(OUT, EXTRACTED)
print("saved", EXTRACTED)
