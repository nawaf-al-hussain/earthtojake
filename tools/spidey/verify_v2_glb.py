#!/usr/bin/env python3
"""A/B the v2 anim GLB against the bake's intended pose for one clip.

Path A (three.js): parse GLB node tree, rest TRS, animation samplers for the
clip, sample at t like three (lerp/slerp shortest-path), compose locals down
the node tree, read joint world translations (and skinned position error via
IBMs).

Path B (bake intent): import bake_v2 and re-run bake_frame at the same t for
the same clip, then accumulate the returned locals over the GLB rest
translations to get intended world joint positions.

Reports the per-bone world position deviation A vs B.
"""
import json, struct, sys, os
import numpy as np

sys.path.insert(0, '/home/z/my-project/scripts')
os.environ.setdefault('B2_OUT', '/tmp/b2out')
import importlib.util
spec = importlib.util.spec_from_file_location('bake_v2', '/home/z/my-project/scripts/bake_v2.py')
b2 = importlib.util.module_from_spec(spec)
# prevent bake() at import
import types
try:
    spec.loader.exec_module(b2)
except SystemExit:
    pass


def trs(t, q, s):
    x, y, z, w = q
    R = np.array([
        [1-2*(y*y+z*z), 2*(x*y-z*w), 2*(x*z+y*w)],
        [2*(x*y+z*w), 1-2*(x*x+z*z), 2*(y*z-x*w)],
        [2*(x*z-y*w), 2*(y*z+x*w), 1-2*(x*x+y*y)]], dtype=np.float64)
    m = np.eye(4)
    m[:3, :3] = R * s
    m[:3, 3] = t
    return m

def slerp(a, b, u):
    d = float(np.dot(a, b))
    bb = b if d >= 0 else -b
    d = abs(d)
    if d > 0.9995:
        v = a + u * (bb - a)
        return v / max(np.linalg.norm(v), 1e-12)
    th = np.arccos(min(1.0, d))
    s = np.sin(th)
    return (np.sin((1-u)*th)/s) * a + (np.sin(u*th)/s) * bb

b2.trs = trs
b2.slerp = slerp

GJ = b2.GJ            # character GLB json (rest)
G_NAME2I = b2.G_NAME2I if hasattr(b2, 'G_NAME2I') else None
if G_NAME2I is None:
    G_NAME2I = {n['name'] if isinstance(n, dict) and 'name' in n else i: i
                for i, n in enumerate(GJ['nodes'])}
    # names may repeat; fix: build explicitly
    G_NAME2I = {}
    for i, n in enumerate(GJ['nodes']):
        nm = n.get('name')
        if nm and nm not in G_NAME2I:
            G_NAME2I[nm] = i

V2 = '/home/z/my-project/work/spidey/out/spider-fuser-anim-v2.glb'
raw = open(V2, 'rb').read()
jlen = struct.unpack('<I', raw[12:16])[0]
VJ = json.loads(raw[20:20 + jlen])
boff = 20 + jlen + 8
bin_data = raw[boff:boff + struct.unpack('<I', raw[20 + jlen:20 + jlen + 4])[0]]

def acc_read(ai):
    a = VJ['accessors'][ai]
    bv = VJ['bufferViews'][a['bufferView']]
    off = boff + 0  # buffer 0 base
    start = bv.get('byteOffset', 0)
    comp = {5126: ('f4', 4), 5123: ('u2', 2), 5125: ('u4', 4), 5121: ('u1', 1)}[a['componentType']]
    ntype = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}[a['type']]
    cnt = a['count']
    arr = np.frombuffer(bin_data, dtype=comp[0], count=cnt * ntype,
                        offset=start).reshape(cnt, ntype)
    return arr

# node tree
nodes = VJ['nodes']
parent = {}
for i, n in enumerate(nodes):
    for c in n.get('children', []):
        parent[c] = i

def quat_to_mat(q):
    return b2.trs(np.zeros(3), q, np.ones(3))

# rest TRS per node, so the override replaces ONLY rotation (three.js semantics)
REST_T = {}
REST_S = {}
for i, n in enumerate(nodes):
    REST_T[i] = np.array(n.get('translation', [0, 0, 0]), dtype=np.float64)
    REST_S[i] = np.array(n.get('scale', [1, 1, 1]), dtype=np.float64)

def local_trs(i):
    n = nodes[i]
    if 'matrix' in n:
        m = np.array(n['matrix'], dtype=np.float64).reshape(4, 4).T
        return m
    return b2.trs(REST_T[i], np.array(n.get('rotation', [0, 0, 0, 1]), dtype=np.float64), REST_S[i])

def world_chain(overrides=None):
    memo = {}
    def rec(i):
        if i in memo: return memo[i]
        m = b2.trs(REST_T[i], np.array(nodes[i].get('rotation', [0, 0, 0, 1]), dtype=np.float64), REST_S[i])
        if overrides and i in overrides:
            m = b2.trs(REST_T[i], overrides[i], REST_S[i])  # rotation replaced
        p = parent.get(i)
        memo[i] = (rec(p) @ m) if p is not None else m
        for c in nodes[i].get('children', []):
            rec(c)
        return memo[i]
    for i in range(len(nodes)):
        rec(i)
    return memo

def sample_clip(clip_name, t):
    """returns {node_index: rot_matrix_override} at time t (three semantics)."""
    anim = next(a for a in VJ['animations'] if a['name'] == clip_name)
    ov = {}
    for ch in anim['channels']:
        tgt = ch['target']
        if tgt['path'] != 'rotation': continue
        s = anim['samplers'][ch['sampler']]
        times = acc_read(s['input']).reshape(-1)
        vals = acc_read(s['output']).reshape(-1, 4)
        if len(times) == 1:
            q = b2.qn(vals[0])
        else:
            i = int(np.searchsorted(times, t, side='right') - 1)
            i = max(0, min(i, len(times) - 2))
            u = (t - times[i]) / max(times[i + 1] - times[i], 1e-9)
            u = min(max(u, 0.0), 1.0)
            qa, qb = vals[i], vals[i + 1]
            q = b2.qn(b2.slerp(qa, qb, u))
        ov[tgt['node']] = q
    return ov

def joint_world_positions(mats):
    skin = VJ['skins'][0]
    out = {}
    for j in skin['joints']:
        m = mats[j]
        out[nodes[j].get('name', str(j))] = m[:3, 3].copy()
    return out

# ---- Path B: intended frame from the bake ----
def intended_frame(clip_name, t):
    names, best = b2.load_clips()
    if clip_name not in best:
        raise SystemExit('clip not found: ' + clip_name)
    rec, _rank, kind = best[clip_name]
    stop = float(rec.get('stopTime') or 0) or float(rec['duration'] or 0.01)
    rate = min(float(rec.get('sampleRate') or 30.0), 30.0)
    tt = t % min(stop, max(times_stop := stop, 1e-3)) if False else min(t, stop)
    av = b2.av_at(rec, tt)
    _, rootQ0 = b2.root_of(b2.av_at(rec, 0.0))
    import numpy as _np
    Yaw0 = b2.qaa(_np.array([0., 1., 0.]), b2.yaw_of(rootQ0))
    _, rootQ = b2.root_of(av)
    rootQ_rel = b2.qn(b2.qmul(b2.qn(b2.qconj(Yaw0)), rootQ))
    out = {}
    b2.bake_frame(av, rootQ_rel, out, kind == 'ik')
    return out

def intended_world(out):
    """accumulate locals over rest translations exactly like bake intends:
    world_j = world_parent * T(rest_local_t) * R(out[j]); translation of j is
    the world translation."""
    mats = {}
    def rec(i):
        if i in mats: return mats[i]
        pm = np.eye(4)
        p = parent.get(i)
        if p is not None:
            pm = rec(p)
        nm = nodes[i].get('name')
        n = nodes[i]
        t = np.array(n.get('translation', [0, 0, 0]), dtype=np.float64)
        s = np.array(n.get('scale', [1, 1, 1]), dtype=np.float64)
        q = None
        if nm and nm in out:
            q = out[nm]
        else:
            q = np.array(n.get('rotation', [0, 0, 0, 1]), dtype=np.float64)
        m = pm @ b2.trs(t, q, s)
        mats[i] = m
        return m
    for i in range(len(nodes)):
        rec(i)
    return mats

def compare(clip, t):
    ov = sample_clip(clip, t)
    matsA = world_chain(ov)
    posA = joint_world_positions(matsA)
    outB = intended_frame(clip, t)
    matsB = intended_world(outB)
    skin = VJ['skins'][0]
    posB = {nodes[j].get('name', str(j)): matsB[j][:3, 3].copy() for j in skin['joints']}
    print(f'clip={clip} t={t}')
    rows = []
    for nm in sorted(posA):
        if nm not in posB: continue
        d = float(np.linalg.norm(posA[nm] - posB[nm]))
        rows.append((d, nm, posA[nm].copy(), posB[nm].copy()))
    rows.sort(reverse=True)
    for d, nm, a, bb in rows[:15]:
        print(f'  {d*100:7.2f} cm  {nm}')
    print(f'  mean={sum(r[0] for r in rows)/len(rows)*100:.2f} cm  max={rows[0][0]*100:.2f} cm  bones={len(rows)}')
    return rows

if __name__ == '__main__':
    clip = sys.argv[1] if len(sys.argv) > 1 else 'Idle'
    t = float(sys.argv[2]) if len(sys.argv) > 2 else 0.5
    compare(clip, t)
