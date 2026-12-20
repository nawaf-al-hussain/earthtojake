#!/usr/bin/env python3
"""Compute skinned vertex positions at a given time using the exact glTF
skinning formula, and dump a point-cloud projection to check for shredding."""
import json, struct, sys
import numpy as np

V2 = '/home/z/my-project/work/spidey/out/spider-fuser-anim-v2.glb'
raw = open(V2, 'rb').read()
jlen = struct.unpack('<I', raw[12:16])[0]
VJ = json.loads(raw[20:20 + jlen])
boff = 20 + jlen + 8
bin_data = raw[boff:boff + struct.unpack('<I', raw[20 + jlen:20 + jlen + 4])[0]]
nodes = VJ['nodes']
parent = {}
for i, n in enumerate(nodes):
    for c in n.get('children', []):
        parent[c] = i

def acc(ai):
    a = VJ['accessors'][ai]
    bv = VJ['bufferViews'][a['bufferView']]
    comp = {5126: 'f4', 5123: 'u2', 5125: 'u4', 5121: 'u1'}[a['componentType']]
    nt = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}[a['type']]
    return np.frombuffer(bin_data, dtype=comp, count=a['count'] * nt,
                         offset=bv.get('byteOffset', 0)).reshape(a['count'], nt)

def trs(t, q, s):
    x, y, z, w = q
    R = np.array([[1-2*(y*y+z*z), 2*(x*y-z*w), 2*(x*z+y*w)],
                  [2*(x*y+z*w), 1-2*(x*x+z*z), 2*(y*z-x*w)],
                  [2*(x*z-y*w), 2*(y*z+x*w), 1-2*(x*x+y*y)]])
    m = np.eye(4); m[:3, :3] = R * s; m[:3, 3] = t
    return m

REST_T = {i: np.array(n.get('translation', [0, 0, 0]), float) for i, n in enumerate(nodes)}
REST_R = {i: np.array(n.get('rotation', [0, 0, 0, 1]), float) for i, n in enumerate(nodes)}
REST_S = {i: np.array(n.get('scale', [1, 1, 1]), float) for i, n in enumerate(nodes)}

def sample_quats(clip, t):
    anim = next(a for a in VJ['animations'] if a['name'] == clip)
    q = {}
    for ch in anim['channels']:
        if ch['target']['path'] != 'rotation': continue
        s = anim['samplers'][ch['sampler']]
        ts = acc(s['input']).reshape(-1); vs = acc(s['output']).reshape(-1, 4)
        if len(ts) == 1: q[ch['target']['node']] = vs[0]
        else:
            i = max(0, min(int(np.searchsorted(ts, t, 'right')) - 1, len(ts) - 2))
            u = min(max((t - ts[i]) / max(ts[i+1] - ts[i], 1e-9), 0), 1)
            a, b = vs[i], vs[i+1]
            d = float(np.dot(a, b)); bb = b if d >= 0 else -b
            if abs(d) > .9995: v = a + u*(bb-a); v /= max(np.linalg.norm(v), 1e-12); q[ch['target']['node']] = v
            else:
                th = np.arccos(min(1, abs(d))); s0 = np.sin(th)
                q[ch['target']['node']] = (np.sin((1-u)*th)/s0)*a + (np.sin(u*th)/s0)*bb
    return q

def worlds(qov):
    memo = {}
    def rec(i):
        if i in memo: return memo[i]
        m = trs(REST_T[i], qov.get(i, REST_R[i]), REST_S[i])
        p = parent.get(i)
        memo[i] = (rec(p) @ m) if p is not None else m
        for c in nodes[i].get('children', []):
            rec(c)
        return memo[i]
    for i in range(len(nodes)):
        if i not in memo: rec(i)
    return memo

skin = VJ['skins'][0]
joints = skin['joints']
IBM = acc(skin['inverseBindMatrices']).reshape(-1, 4, 4)  # column-major -> transpose
IBM = [np.array(m).T for m in acc(skin['inverseBindMatrices']).reshape(-1, 4, 4)]
print('joints:', len(joints), 'IBMs:', len(IBM))

# mesh
mesh_node = next(i for i, n in enumerate(nodes) if 'mesh' in n)
mesh = VJ['meshes'][nodes[mesh_node]['mesh']]
prim = mesh['primitives'][0]
POS = acc(prim['attributes']['POSITION']).astype(np.float64)
JOI = acc(prim['attributes']['JOINTS_0']).astype(int)
WEI = acc(prim['attributes']['WEIGHTS_0']).astype(np.float64)
print('verts:', len(POS), 'mesh node:', nodes[mesh_node].get('name'))

qov = sample_quats('Idle', float(sys.argv[1]) if len(sys.argv) > 1 else 0.5)
W = worlds(qov)
jmat = [W[j] @ IBM[k] for k, j in enumerate(joints)]  # world-space joint transforms

# glTF: skinned = sum_i w_i * (joint_i * IBM_i) * v  (mesh-local space, then
# transform by the mesh node world -- cancel the AdvancedSuit x10 for the check)
out = np.zeros_like(POS)
for k in range(4):
    w = WEI[:, k:k+1]
    jidx = JOI[:, k]
    M = np.stack([jmat[j] for j in jidx])  # N x 4 x 4
    v4 = np.hstack([POS, np.ones((len(POS), 1))])
    out += w * np.einsum('nij,nj->ni', M, v4)[:, :3]

# mesh node world (scale 10) applied
mn = W[mesh_node]
outw = (mn @ np.hstack([out, np.ones((len(out), 1))]).T).T[:, :3]
print('skinned bbox min:', outw.min(axis=0).round(2), 'max:', outw.max(axis=0).round(2))
ext = outw.max(axis=0) - outw.min(axis=0)
print('extent:', ext.round(2))
# exploded vertices: distance from the character axis (x=z=0, y between 0..2)
r = np.linalg.norm(outw[:, [0, 2]], axis=1)
bad = (r > 1.0).sum()
print('verts with horizontal radius >1m:', bad, '/', len(POS))
np.save('/tmp/skinned.npy', outw)
