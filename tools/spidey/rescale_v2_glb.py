#!/usr/bin/env python3
"""Rescale the SpiderFuser GLB to a scale-free skeleton (three.js-safe).

The source tree: SpiderFuser_root -> AdvancedSuit(x10) -> {Armature ->
Hips(x0.1) -> bones, SpiderFuser_mesh}. Effective scale is 1 inside the
skeleton (10 x 0.1) and 10 for the mesh vertices.

Why strip: three.js skinning breaks with a scaled ancestor (bindMatrix path)
-- perfect at rest, shredded the moment a clip plays (numpy glTF-spec
skinning on the same GLB renders perfectly, so the data is right and the
renderer's assumption is the problem).

Transform:
  - every node scale -> 1
  - translation_new = translation x (product of ORIGINAL ancestor scales,
    exclusive of the node's own scale)
  - mesh POSITION x10 (the mesh node's ancestor scale)
  - IBM recomputed as inverse(bind world) from the NEW rest tree
  - rotations, weights, animation tracks (rotation-only) untouched
"""
import json, struct, sys
import numpy as np

SRC = sys.argv[1] if len(sys.argv) > 1 else '/home/z/my-project/work/spidey/out/spider-fuser-anim-v2.glb'
DST = sys.argv[2] if len(sys.argv) > 2 else '/home/z/my-project/work/spidey/out/spider-fuser-anim-v2-scale1.glb'

raw = open(SRC, 'rb').read()
jlen = struct.unpack('<I', raw[12:16])[0]
VJ = json.loads(raw[20:20 + jlen])
boff = 20 + jlen + 8
blen = struct.unpack('<I', raw[20 + jlen:20 + jlen + 4])[0]
bin_data = bytearray(raw[boff:boff + blen])
nodes = VJ['nodes']
parent = {}
for i, n in enumerate(nodes):
    for c in n.get('children', []):
        assert c not in parent
        parent[c] = i

def acc_read(ai):
    a = VJ['accessors'][ai]
    bv = VJ['bufferViews'][a['bufferView']]
    comp = {5126: 'f4', 5123: 'u2', 5125: 'u4', 5121: 'u1'}[a['componentType']]
    nt = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}[a['type']]
    return np.frombuffer(bin_data, dtype=comp, count=a['count'] * nt,
                         offset=bv.get('byteOffset', 0)).reshape(a['count'], nt).copy()

def acc_write(ai, arr):
    a = VJ['accessors'][ai]
    bv = VJ['bufferViews'][a['bufferView']]
    dt = {5126: 'f4', 5123: 'u2', 5125: 'u4', 5121: 'u1'}[a['componentType']]
    flat = np.asarray(arr, dtype=dt).reshape(-1)
    assert flat.nbytes <= bv['byteLength'], 'accessor grow unsupported'
    o = bv.get('byteOffset', 0)
    bin_data[o:o + flat.nbytes] = flat.tobytes()

# --- ancestor scale product (exclusive), from the ORIGINAL scales ---
def anc_scale(i):
    a = 1.0
    p = parent.get(i)
    while p is not None:
        a *= nodes[p].get('scale', [1, 1, 1])[0]
        p = parent.get(p)
    return a

# snapshot cumulative ancestor scales BEFORE stripping anything
A_OF = [anc_scale(i) for i in range(len(nodes))]
changed = 0
for i, n in enumerate(nodes):
    s = n.get('scale')
    if s and any(abs(x - 1) > 1e-6 for x in s):
        n['scale'] = [1.0, 1.0, 1.0]
        changed += 1
    if 'translation' in n:
        A = A_OF[i]
        n['translation'] = [float(x * A) for x in n['translation']]
print('scale-stripped nodes:', changed)

def trs(t, q, s):
    x, y, z, w = q
    R = np.array([[1-2*(y*y+z*z), 2*(x*y-z*w), 2*(x*z+y*w)],
                  [2*(x*y+z*w), 1-2*(x*x+z*z), 2*(y*z-x*w)],
                  [2*(x*z-y*w), 2*(y*z+x*w), 1-2*(x*x+y*y)]])
    m = np.eye(4); m[:3, :3] = R * s; m[:3, 3] = t
    return m

def worlds():
    memo = {}
    def rec(i):
        if i in memo: return memo[i]
        n = nodes[i]
        m = trs(np.array(n.get('translation', [0, 0, 0]), float),
                np.array(n.get('rotation', [0, 0, 0, 1]), float),
                np.array(n.get('scale', [1, 1, 1]), float))
        p = parent.get(i)
        memo[i] = (rec(p) @ m) if p is not None else m
        for c in n.get('children', []):
            rec(c)
        return memo[i]
    for i in range(len(nodes)):
        if i not in memo: rec(i)
    return memo

# --- mesh vertices ---
for m in VJ.get('meshes', []):
    for prim in m['primitives']:
        ai = prim['attributes']['POSITION']
        acc_write(ai, acc_read(ai) * 10.0)
print('mesh vertices x10')

# --- IBMs from the new bind tree ---
W = worlds()
for sk in VJ.get('skins', []):
    joints = sk['joints']
    ibm = np.stack([np.linalg.inv(W[j]) for j in joints]).astype(np.float32)
    # store column-major (glTF): transpose each 4x4, then flatten row-major
    acc_write(sk['inverseBindMatrices'], ibm.transpose(0, 2, 1).reshape(len(joints), 16))
    # verify round-trip: bind world of hips in the new tree
    hips = next(j for j in joints if nodes[j].get('name') == 'mixamorig:Hips')
    print('new Hips bind world translation:', W[hips][:3, 3].round(4))
print('IBMs recomputed:', len(VJ.get('skins', [])))

# --- write ---
new_json = json.dumps(VJ, separators=(',', ':')).encode()
pad = (4 - len(new_json) % 4) % 4
new_json += b' ' * pad
while len(bin_data) % 4: bin_data += b'\x00'
total = 12 + 8 + len(new_json) + 8 + len(bin_data)
out = struct.pack('<III', 0x46546C67, 2, total)
out += struct.pack('<II', len(new_json), 0x4E4F534A) + new_json
out += struct.pack('<II', len(bin_data), 0x004E4942) + bytes(bin_data)
open(DST, 'wb').write(out)
print('written:', DST, f'{len(out)/1e6:.2f} MB')
