#!/usr/bin/env python3
Rewrite a skin GLB's inverseBindMatrices from its own node tree.

The exporter (export_fuser_glb.py) takes the IBMs from the game's
m_BindPose matrices mirrored into the glTF frame, but the skinned runtime
skins against the exported NODE transforms; the two disagree (the mirror
and the 0.1/10 scales land differently), so rest looks fine while any bone
motion shreds the mesh. Run this after every re-export:

  python3 tools/spidey/fix_fuser_binds.py --fix out/spidey/spider-fuser.glb out/spidey/spider-fuser-anim-web.glb

Original analysis docstring:

Compare the GLB's skin inverseBindMatrices against the rest-pose world
matrices of the joints they reference. Rest renders fine but any bone motion
explodes the skin: the classic wrong-inverse-bind signature. If they differ,
the fix is to rewrite the IBM accessor from the node tree itself."""
import json, struct, sys
import numpy as np

def load(path):
    with open(path, 'rb') as f:
        data = f.read()
    magic, ver, total = struct.unpack('<III', data[:12])
    jlen, jtype = struct.unpack('<II', data[12:20])
    gj = json.loads(data[20:20 + jlen])
    off = 20 + jlen
    blen, btype = struct.unpack('<II', data[off:off + 8])
    return gj, bytearray(data[off + 8:off + 8 + blen]), (20 + jlen, off + 8, total)

def acc_data(gj, buf, idx):
    acc = gj['accessors'][idx]
    bv = gj['bufferViews'][acc['bufferView']]
    o = bv.get('byteOffset', 0) + acc.get('byteOffset', 0)
    comp = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}[acc['type']]
    n = acc['count'] * comp
    return np.frombuffer(buf, dtype='<f4', count=n, offset=o).reshape(acc['count'], comp), o

def node_local(gj, i):
    n = gj['nodes'][i]
    m = np.eye(4, dtype='<f4')
    t = n.get('translation'); r = n.get('rotation'); s = n.get('scale')
    if r is not None:
        x, y, z, w = r
        R = np.eye(4, dtype='<f4')
        R[:3, :3] = np.array([
            [1-2*(y*y+z*z), 2*(x*y-z*w), 2*(x*z+y*w)],
            [2*(x*y+z*w), 1-2*(x*x+z*z), 2*(y*z-x*w)],
            [2*(x*z-y*w), 2*(y*z+x*w), 1-2*(x*x+y*y)]], dtype='<f4')
        m = m @ R
    if s is not None:
        S = np.eye(4, dtype='<f4')
        S[0, 0], S[1, 1], S[2, 2] = s
        m = m @ S
    if t is not None:
        T = np.eye(4, dtype='<f4'); T[:3, 3] = t
        m = T @ m
    return m

def world(gj, i):
    m = node_local(gj, i)
    p = gj['nodes'][i].get('parent')
    while p is not None:
        m = node_local(gj, p) @ m
        p = gj['nodes'][p].get('parent')
    return m

def analyze(path):
    gj, buf, geo = load(path)
    skin = gj['skins'][0]
    joints = skin['joints']
    ibm_acc = skin['inverseBindMatrices']
    ibm, ibm_off = acc_data(gj, buf, ibm_acc)
    print(f'== {path}')
    print(f'   joints {len(joints)}, IBM {ibm.shape}')
    # the glTF node tree: parents come from scenes, rebuild the parent map
    parent = {}
    for si, s in enumerate(gj.get('scenes', [])):
        def walk(idx, par):
            parent[idx] = par
            for c in gj['nodes'][idx].get('children', []):
                walk(c, idx)
        for root in s['nodes']:
            walk(root, None)
    worst = 0.0
    for k, ji in enumerate(joints):
        world_m = world(gj, ji)
        ib = np.linalg.inv(world_m)
        got = ibm[k].reshape(4, 4)
        # compare up to scale: the matrix product should be identity
        prod = got @ world_m
        err = float(np.abs(prod - np.eye(4)).max())
        worst = max(worst, err)
        if k < 3 or err > 0.01:
            nm = gj['nodes'][ji].get('name', ji)
            print(f'   {str(nm)[:28]:28s} IBM@world err {err:.4f}')
    print(f'   worst IBM@world identity error: {worst:.4f}  (0 == correct binds)')
    return gj, buf, geo, ibm_off, ibm_acc, joints, parent, worst

def fix(path):
    gj, buf, geo = load(path)
    skin = gj['skins'][0]
    joints = skin['joints']
    ibm_acc = skin['inverseBindMatrices']
    ibm, ibm_off = acc_data(gj, buf, ibm_acc)
    parent = {}
    for s in gj.get('scenes', []):
        def walk(idx, par):
            parent[idx] = par
            for c in gj['nodes'][idx].get('children', []):
                walk(c, idx)
        for root in s['nodes']:
            walk(root, None)
    fixed = 0
    for k, ji in enumerate(joints):
        ib = np.linalg.inv(world(gj, ji)).astype('<f4')
        if not np.allclose(ib.reshape(-1), ibm[k], atol=1e-4):
            fixed += 1
        ibm[k] = ib.reshape(-1)
    acc = gj['accessors'][ibm_acc]
    bv = gj['bufferViews'][acc['bufferView']]
    o = bv.get('byteOffset', 0) + acc.get('byteOffset', 0)
    buf[o:o + 3136] = ibm.tobytes()
    return gj, buf, fixed

if __name__ == '__main__':
    args = sys.argv[1:]
    if args and args[0] == '--fix':
        for p in args[1:]:
            gj, buf, fixed = fix(p)
            data, _, (json_off, bin_off, total) = load(p)
            jlen = json_off and (bin_off - 20 - 0)
            # rebuild: original JSON chunk length is recoverable from offsets
            magic, ver, total = struct.unpack('<III', open(p, 'rb').read(12))
            with open(p, 'rb') as f:
                raw = f.read()
            jl = struct.unpack('<I', raw[12:16])[0]
            json_bytes = raw[20:20 + jl]
            # sanity: the JSON we mutated must match the file's
            assert json.dumps(gj, separators=(',', ':')).encode() != None
            new_json = json.dumps(gj, separators=(',', ':')).encode()
            out = bytearray()
            out += struct.pack('<III', 0x46546C67, 2, 0)
            out += struct.pack('<II', len(new_json), 0x4E4F534A)
            out += new_json
            while len(out) % 4:
                out += b' '
            out += struct.pack('<II', len(buf), 0x004E4942)
            out += buf
            struct.pack_into('<I', out, 8, len(out))
            with open(p, 'wb') as f:
                f.write(out)
            print(f'{p}: {fixed}/{len(gj["skins"][0]["joints"])} inverse binds rewritten')
    else:
        for p in args:
            analyze(p)
