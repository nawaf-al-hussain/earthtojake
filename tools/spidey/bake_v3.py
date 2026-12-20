#!/usr/bin/env python3
"""SpiderFuser animation baker v3.

What changed vs v2 (diagnosed 2026-12-20):
  - v2's limb IK solve placed joint ORIGINS exactly (verified against the
    game's baked 6D targets) but built the limb bone FRAMES with invented
    hinge references -- every arm/leg bone ended up rolled 100-170 deg away
    from its bind frame. Joint positions looked right in stick-figure QA
    (which plots origins only) while the skinned mesh shredded around the
    twisted bones in any real renderer.
  - v3 keeps v2's verified parts (hips from RootT/RootQ, spine/neck/head/
    shoulders via the runtime axes path -- 10-25 deg from bind on idle, sane)
    and rebuilds the limb frames:
      * each limb bone's world frame = shortest-arc swing that carries its
        BIND bone direction onto the CURRENT bone direction (origins from
        v2's exact IK solve), i.e. minimal twist
      * the end effectors (hands/feet) take the game's own orientation
        (m2(tq), the same conjugation the verified muscle path uses)
  - the GLB is written with a scale-free skeleton (the AdvancedSuit x10 and
    the Hips x0.1 baked into translations/vertices/IBMs): three.js skinning
    breaks with a scaled ancestor (bindMatrix path) -- correct at rest,
    shredded once a clip plays.
"""
import json, math, os, struct, sys
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import importlib.util
_spec = importlib.util.spec_from_file_location('bake_v2', '/home/z/my-project/scripts/bake_v2.py')
b2 = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(b2)

OUT_GLB = '/home/z/my-project/work/spidey/out/spider-fuser-anim-v3.glb'
OUT_MANIFEST = '/home/z/my-project/work/spidey/out/spidey-anims-v3-manifest.json'
SUIT_PNG = '/home/z/my-project/download/spiderfuser/suits/AdvancedSuit.png'

qn, qmul, qconj, qrot, qaa, qang = b2.qn, b2.qmul, b2.qconj, b2.qrot, b2.qaa, b2.qang
m2, s4_local, two_bone = b2.m2, b2.s4_local, b2.two_bone
GJt, GJq, HIPS_POS, HIPS_LOCAL_Q = b2.GJt, b2.GJq, b2.HIPS_POS, b2.HIPS_LOCAL_Q
LEG, ARM, G_NAME2I, G_NODES = b2.LEG, b2.ARM, b2.G_NAME2I, b2.G_NODES

# ---------- bind-frame reference data (computed once from the rest tree) ----------
def rest_world_pos(nm):
    return b2.rest_world_pos(nm)

def rest_world_q(nm):
    return b2.rest_world_q(nm)

BIND_POS = {}
BIND_Q = {}
for nm in G_NAME2I:
    if nm and nm.startswith('mixamorig:'):
        BIND_POS[nm] = rest_world_pos(nm)
        BIND_Q[nm] = rest_world_q(nm)

def bind_child(nm):
    """the joint's main continuation child (longest rest translation among
    mixamorig children) -- defines the bone direction"""
    best, blen = None, -1.0
    for cn in G_NAME2I:
        if not cn or not cn.startswith('mixamorig:') or cn == nm:
            continue
        # direct child?
        cur = cn
        while True:
            p = b2.G_PARENT.get(G_NAME2I[cur])
            if p is None: break
            if p == G_NAME2I[nm]:
                l = float(np.linalg.norm(GJt[cn]))
                if l > blen: blen, best = l, cn
                break
            cur = b2.G_NODES[p].get('name')
            if cur is None: break
    return best

BIND_DIR = {}
for nm in BIND_POS:
    c = bind_child(nm)
    if c:
        d = BIND_POS[c] - BIND_POS[nm]
        l = float(np.linalg.norm(d))
        if l > 1e-6:
            BIND_DIR[nm] = d / l

def quat_between(a, b):
    """shortest-arc rotation from unit vec a onto unit vec b"""
    c = float(np.dot(a, b))
    if c > 0.999999:
        return np.array([0., 0., 0., 1.])
    if c < -0.999999:
        # 180 deg about any axis orthogonal to a
        ax = np.cross(a, np.array([1., 0., 0.]))
        if np.linalg.norm(ax) < 1e-6:
            ax = np.cross(a, np.array([0., 1., 0.]))
        ax /= np.linalg.norm(ax)
        return qaa(ax, np.pi)
    axis = np.cross(a, b)
    axis = axis / max(np.linalg.norm(axis), 1e-12)
    return qn(np.concatenate([axis * np.sqrt(max(0.0, 0.5 * (1 - c))),
                              [np.sqrt(max(0.0, 0.5 * (1 + c)))]]))

def swing_frame(bone, origin_w, child_w, ref_dir=None):
    """world rotation: bind frame swung so the bone points at its child.

    With ref_dir (the parent bone's current direction), the frame is also
    TWISTED about the bone axis so the bind frame's reference axis lands in
    the bend plane (ref_dir x bone_dir) -- carries the parent's roll instead
    of taking an independent shortest arc, which is what shredded the skin
    between adjacent bones during motion."""
    cur = child_w - origin_w
    l = float(np.linalg.norm(cur))
    if l < 1e-9:
        return BIND_Q[bone]
    cur /= l
    if bone not in BIND_DIR:
        return BIND_Q[bone]
    sw = quat_between(BIND_DIR[bone], cur)
    q = qn(qmul(sw, BIND_Q[bone]))
    if ref_dir is None:
        return q
    # reference axis of the bind frame: the bind world Y axis of the bone
    a0 = qrot(BIND_Q[bone], np.array([0., 1., 0.]))
    # where the swing leaves it
    a0s = qrot(q, a0)
    # desired: project a0 into the plane spanned by bone_dir and ref_dir's
    # perpendicular -- i.e. orthogonal to the bend-plane normal
    n = np.cross(ref_dir, cur)
    ln = float(np.linalg.norm(n))
    if ln < 1e-6:
        return q  # straight chain: swing only
    n /= ln
    a0p = a0s - n * float(np.dot(a0s, n))
    la = float(np.linalg.norm(a0p))
    if la < 1e-6:
        return q
    a0p /= la
    # signed twist from a0s to a0p about cur
    cross = np.cross(a0s, a0p)
    s = float(np.dot(cross, cur))
    c = float(np.dot(a0s, a0p))
    ang = float(np.arctan2(s, c))
    if abs(ang) < 1e-4:
        return q
    tw = qaa(cur, ang)
    return qn(qmul(tw, q))

# ---------- the frame bake ----------
def bake_frame(av, rootQ_rel_u, out, ik):
    """one frame: out[name] = glTF local rotation. Spine/hips per v2; limbs
    rebuilt on v2's exact IK positions with minimal-twist frames."""
    rootG = m2(rootQ_rel_u)
    hipsG = qn(qmul(rootG, m2(HIPS_LOCAL_Q)))
    out['mixamorig:Hips'] = hipsG
    # muscle-driven upper body (v2, verified sane)
    for mb, _cnt in b2.MUSCLE_BONES:
        mn = b2.HUMAN_TO_MODEL.get(mb)
        if mn is None: continue
        mi = b2.AV_N2I.get(mn)
        if mi is None: continue
        ax_i = b2.H_AXES_ID[mi - 1] if 0 <= mi - 1 < len(b2.H_AXES_ID) else -1
        if ax_i is None or ax_i < 0 or ax_i >= len(b2.HAXES): continue
        lo, hi = b2.MUSCLE_SLICES[mb]
        dofs = {j: av.get(42 + lo + j, 0.0) for j in range(hi - lo)}
        out[mn] = m2(s4_local(b2.AV_BIND[mi][1], b2.HAXES[ax_i], dofs))
    if not ik:
        return hipsG
    # ---- legs: v2's exact positions, v3 frames ----
    for side, (up, mid, end) in LEG.items():
        tb = 14 if side == 'Left' else 21
        rel = np.array([av.get(tb, 0.), av.get(tb+1, 0.), av.get(tb+2, 0.)])
        tq = qn(np.array([av.get(tb+3, 0.), av.get(tb+4, 0.), av.get(tb+5, 0.), av.get(tb+6, 1.)]))
        if float(np.linalg.norm(rel)) < 1e-6: continue
        target = HIPS_POS + qrot(hipsG, b2.mirror_v(rel - b2.HIPS_LOCAL_T))
        tq_g = m2(tq)
        up_pos = HIPS_POS + qrot(hipsG, GJt[up])
        L1 = float(np.linalg.norm(GJt[mid])); L2 = float(np.linalg.norm(GJt[end]))
        fwd = qrot(hipsG, b2.FWD_LOCAL)
        outv = qrot(hipsG, b2.OUT_L_LOCAL if side == 'Left' else b2.OUT_R_LOCAL)
        pole = fwd + 0.3 * outv
        knee = two_bone(up_pos, target, L1, L2, pole)
        d_up = knee - up_pos; d_up /= max(float(np.linalg.norm(d_up)), 1e-9)
        q_up_w = swing_frame(up, up_pos, knee)
        q_mid_w = swing_frame(mid, knee, target, ref_dir=d_up)
        out[up] = qn(qmul(qn(qconj(hipsG)), q_up_w))
        out[mid] = qn(qmul(qn(qconj(q_up_w)), q_mid_w))
        # end-effector: the game's own rotation as the bone's LOCAL (tq is the
        # clip's stored local for the IK-driven bone)
        out[end] = tq_g
    # ---- arms: v2's exact positions, v3 frames ----
    pos = HIPS_POS.copy(); q = hipsG
    for nm in ['mixamorig:Spine', 'mixamorig:Spine1', 'mixamorig:Spine2']:
        pos = pos + qrot(q, GJt[nm])
        q = qn(qmul(q, out.get(nm, GJq[nm])))
    for side, (sh, up, mid, end) in ARM.items():
        tb = 28 if side == 'Left' else 35
        rel = np.array([av.get(tb, 0.), av.get(tb+1, 0.), av.get(tb+2, 0.)])
        tq = qn(np.array([av.get(tb+3, 0.), av.get(tb+4, 0.), av.get(tb+5, 0.), av.get(tb+6, 1.)]))
        if float(np.linalg.norm(rel)) < 1e-6: continue
        target = HIPS_POS + qrot(hipsG, b2.mirror_v(rel - b2.HIPS_LOCAL_T))
        tq_g = m2(tq)
        sh_pos = pos + qrot(q, GJt[sh])
        sh_w = qn(qmul(q, out.get(sh, GJq[sh])))
        up_pos = sh_pos + qrot(sh_w, GJt[up])
        L1 = float(np.linalg.norm(GJt[mid])); L2 = float(np.linalg.norm(GJt[end]))
        bend_rest = qrot(hipsG, b2.UP_LOCAL) + (qrot(hipsG, b2.RIGHT_LOCAL) *
                                                (-0.4 if side == 'Left' else 0.4))
        elbow = two_bone(up_pos, target, L1, L2, bend_rest)
        d_up = elbow - up_pos; d_up /= max(float(np.linalg.norm(d_up)), 1e-9)
        q_up_w = swing_frame(up, up_pos, elbow)
        q_mid_w = swing_frame(mid, elbow, target, ref_dir=d_up)
        out[up] = qn(qmul(qn(qconj(sh_w)), q_up_w))
        out[mid] = qn(qmul(qn(qconj(q_up_w)), q_mid_w))
        out[end] = tq_g
    return hipsG

# ---------- bake loop (same sampling as v2) ----------
def bake():
    names, best = b2.load_clips()
    missing = [n for n in names if n not in best]
    print('gameplay clips:', len(names), 'missing:', missing)
    animations = []
    stats = {'ik': 0, 'muscle': 0, 'generic-skip': 0, 'frames': 0}
    seen = {}
    for cn in names + [e for e in b2.EXTRA_CLIPS if e in best and e not in names]:
        if cn not in best:
            animations.append({'name': cn, 'skipped': 'not-found'})
            continue
        rec, _rank, kind = best[cn]
        if kind == 'generic':
            animations.append({'name': cn, 'skipped': 'generic (foreign rig)'})
            stats['generic-skip'] += 1
            continue
        stop = float(rec.get('stopTime') or 0) or float(rec['duration'] or 0.01)
        rate = min(float(rec.get('sampleRate') or 30.0), 30.0)
        n = max(2, min(int(round(stop * rate)) + 1, 1200))
        times = [i / rate for i in range(n)]
        if times[-1] > stop: times[-1] = stop
        av0 = b2.av_at(rec, times[0])
        _, rootQ0 = b2.root_of(av0)
        Yaw0 = qaa(np.array([0., 1., 0.]), b2.yaw_of(rootQ0))
        Yaw0i = qn(qconj(Yaw0))
        ik = kind == 'ik'
        tracks = {}
        for t in times:
            av = b2.av_at(rec, t)
            _, rootQ = b2.root_of(av)
            rootQ_rel = qn(qmul(Yaw0i, rootQ))
            out = {}
            bake_frame(av, rootQ_rel, out, ik)
            for nm, q in out.items():
                if not (np.all(np.isfinite(q)) and abs(np.linalg.norm(q) - 1) < 1e-3):
                    continue
                tr = tracks.setdefault(nm, {'t': [], 'q': []})
                tr['t'].append(t); tr['q'].append(q)
        chans = []
        for nm, tr in tracks.items():
            qs = tr['q']
            q0 = qs[0]
            static = all(qang(q0, qq) < 0.003 for qq in qs)
            chans.append({'bone': nm, 'static': static,
                          'times': [0.0] if static else tr['t'],
                          'q': [q0.tolist()] if static else [qq.tolist() for qq in qs]})
        dur = times[-1]
        entry = {'name': cn, 'duration': dur, 'channels': chans,
                 'loop': True, 'quality': kind}
        prior = seen.get(cn)
        if prior is not None:
            animations[animations.index(prior)] = entry
        else:
            seen[cn] = entry
            animations.append(entry)
        stats[kind] += 1
        stats['frames'] += n
    print('baked:', stats)
    write_glb(animations)
    manifest = {
        'source': 'Spider Fuser v2.05 muscle clips, pose-reconstructed (bake v3)',
        'pipeline': {
            'hips': 'RootT/RootQ yaw-stripped in-place x hipsLocal (m_RootX frame)',
            'spine': 'Unity runtime axes (preQ*R*postQ^-1) -- carried from v2 (verified)',
            'limb-positions': 'exact solve from the game-baked 6D hand/foot IK targets (v2)',
            'limb-frames': 'minimal-twist swing over the exact origins; hands/feet take the game 6D orientation (m2 tq)',
            'skeleton': 'scale-free (AdvancedSuit x10 / Hips x0.1 baked out; IBMs recomputed)',
        },
        'clips': [{'name': a['name'], 'duration': round(a.get('duration', 0), 3),
                   'quality': a.get('quality', a.get('skipped', '?')),
                   'joints': len(a.get('channels', []))} for a in animations],
    }
    with open(OUT_MANIFEST, 'w') as f:
        json.dump(manifest, f, indent=1)
    print('manifest:', OUT_MANIFEST)

# ---------- GLB writer (scale-free skeleton + tracks) ----------
def write_glb(anims):
    gj = json.loads(json.dumps(b2.GJ))
    nodes = gj['nodes']
    parent = {}
    for i, n in enumerate(nodes):
        for c in n.get('children', []):
            parent[c] = i
    bin_off = 12 + 8 + b2._jlen
    blen, = struct.unpack('<I', b2._glb[bin_off:bin_off+4])
    bin_data = bytearray(b2._glb[bin_off+8:bin_off+8+blen])

    def add_bv(buf):
        off = len(bin_data)
        pad = (4 - off % 4) % 4
        bin_data.extend(b'\x00' * pad)
        off += pad
        bin_data.extend(buf)
        gj['bufferViews'].append({'buffer': 0, 'byteOffset': off, 'byteLength': len(buf)})
        return len(gj['bufferViews']) - 1

    def add_acc(arr, ctype, vtype):
        a = np.asarray(arr, dtype=np.float32)
        if a.ndim == 1: a = a.reshape(-1, 1)
        v = add_bv(a.tobytes())
        n = len(a)
        flat = a.reshape(n, -1)
        gj['accessors'].append({'bufferView': v, 'componentType': ctype, 'count': n,
                                'type': vtype,
                                'min': [float(x) for x in flat.min(axis=0)],
                                'max': [float(x) for x in flat.max(axis=0)]})
        return len(gj['accessors']) - 1

    # --- scale-free skeleton ---
    def anc_scale(i):
        a = 1.0
        p = parent.get(i)
        while p is not None:
            a *= nodes[p].get('scale', [1, 1, 1])[0]
            p = parent.get(p)
        return a

    A_OF = [anc_scale(i) for i in range(len(nodes))]
    for i, n in enumerate(nodes):
        if 'matrix' in n:
            raise SystemExit('matrix-form node unsupported')
        s = n.get('scale')
        if s and any(abs(x - 1) > 1e-6 for x in s):
            n['scale'] = [1.0, 1.0, 1.0]
        if 'translation' in n:
            n['translation'] = [float(x * A_OF[i]) for x in n['translation']]
        if 'rotation' in n:
            q = np.array(n['rotation'], dtype=np.float64)
            l = float(np.linalg.norm(q))
            if abs(l - 1) > 1e-4:
                print(f'node {n.get("name")}: rest rotation norm {l:.4f} -> normalized')
            n['rotation'] = [float(x / l) for x in q]
    # mesh vertices x10
    for m in gj.get('meshes', []):
        for prim in m['primitives']:
            ai = prim['attributes']['POSITION']
            a = gj['accessors'][ai]
            bv = gj['bufferViews'][a['bufferView']]
            arr = np.frombuffer(bin_data, dtype='f4', count=a['count']*3,
                                offset=bv.get('byteOffset', 0)).reshape(-1, 3).copy() * 10.0
            o = bv.get('byteOffset', 0)
            bin_data[o:o+arr.nbytes] = arr.tobytes()
    print('skeleton made scale-free, vertices x10')

    # --- IBMs from the new bind tree ---
    def trs(t, q, s):
        x, y, z, w = q
        R = np.array([[1-2*(y*y+z*z), 2*(x*y-z*w), 2*(x*z+y*w)],
                      [2*(x*y+z*w), 1-2*(x*x+z*z), 2*(y*z-x*w)],
                      [2*(x*z-y*w), 2*(y*z+x*w), 1-2*(x*x+y*y)]])
        m = np.eye(4); m[:3, :3] = R * s; m[:3, 3] = t
        return m
    memo = {}
    def world(i):
        if i in memo: return memo[i]
        n = nodes[i]
        m = trs(np.array(n.get('translation', [0, 0, 0]), float),
                np.array(n.get('rotation', [0, 0, 0, 1]), float),
                np.array(n.get('scale', [1, 1, 1]), float))
        p = parent.get(i)
        memo[i] = (world(p) @ m) if p is not None else m
        for c in n.get('children', []):
            world(c)
        return memo[i]
    for i in range(len(nodes)):
        world(i)
    for sk in gj.get('skins', []):
        ibm = np.stack([np.linalg.inv(memo[j]) for j in sk['joints']]).astype(np.float32)
        ai = sk['inverseBindMatrices']
        acc_write_inplace(gj, bin_data, ai, ibm.transpose(0, 2, 1).reshape(len(sk['joints']), 16))
    print('IBMs recomputed')

    # --- tracks ---
    gj.setdefault('animations', [])
    n_anim = 0
    for a in anims:
        if 'channels' not in a: continue
        chans, samplers = [], []
        for ch in a['channels']:
            node = G_NAME2I.get(ch['bone'])
            if node is None: continue
            if ch['static']:
                acc_t = add_acc([0.0], 5126, 'SCALAR')
                acc_q = add_acc([ch['q'][0]], 5126, 'VEC4')
            else:
                acc_t = add_acc(ch['times'], 5126, 'SCALAR')
                acc_q = add_acc(ch['q'], 5126, 'VEC4')
            samplers.append({'input': acc_t, 'output': acc_q, 'interpolation': 'LINEAR'})
            chans.append({'sampler': len(samplers) - 1,
                          'target': {'node': node, 'path': 'rotation'}})
        if chans:
            gj['animations'].append({'name': a['name'], 'channels': chans,
                                     'samplers': samplers})
            n_anim += 1
    print('animations written:', n_anim)

    while len(bin_data) % 4: bin_data.extend(b'\x00')
    new_json = json.dumps(gj, separators=(',', ':')).encode()
    pad = (4 - len(new_json) % 4) % 4
    new_json += b' ' * pad
    total = 12 + 8 + len(new_json) + 8 + len(bin_data)
    out = struct.pack('<III', 0x46546C67, 2, total)
    out += struct.pack('<II', len(new_json), 0x4E4F534A) + new_json
    out += struct.pack('<II', len(bin_data), 0x004E4942) + bytes(bin_data)
    with open(OUT_GLB, 'wb') as f:
        f.write(out)
    print('GLB:', OUT_GLB, f'{len(out)/1e6:.2f} MB')

def acc_write_inplace(gj, bin_data, ai, arr):
    a = gj['accessors'][ai]
    bv = gj['bufferViews'][a['bufferView']]
    flat = np.asarray(arr, dtype=np.float32).reshape(-1)
    assert flat.nbytes <= bv['byteLength']
    o = bv.get('byteOffset', 0)
    bin_data[o:o+flat.nbytes] = flat.tobytes()

if __name__ == '__main__':
    bake()
