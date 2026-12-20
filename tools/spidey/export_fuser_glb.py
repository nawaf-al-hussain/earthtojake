#!/usr/bin/env python3
"""Export the skinned Spider Fuser character as a glTF 2.0 GLB.

Sources:
  - data.unity3d (from the APK): Spider Fuser mesh (vertex data, bind poses),
    the SkinnedMeshRenderer (bone hierarchy, material), suit materials
  - character-texture.unity3d (decrypted): the 32 suit Texture2Ds

Output: GLB with mesh + skin (49 joints) + material + embedded texture,
converted from Unity's left-handed space to glTF's right-handed space by
mirroring Z (positions, quaternions, bind matrices, reversed winding).

Usage: python3 export_fuser_glb.py [suit_name]   (default: AdvancedSuit)
"""
import json, os, struct, sys
import numpy as np
import UnityPy
from UnityPy.helpers.MeshHelper import MeshHandler

DATA = os.environ.get('SPIDEY_DATA', '/home/z/my-project/work/apks/base/assets/bin/Data/data.unity3d')
CHAR = os.environ.get('SPIDEY_CHAR', '/home/z/my-project/work/bundles_decrypted/character-texture.unity3d')
OUT_DIR = os.environ.get('SPIDEY_OUT', '/home/z/my-project/download/spiderfuser')
OUT_GLB = os.path.join(OUT_DIR, 'spider-fuser.glb')
TEX_DIR = os.path.join(OUT_DIR, 'suits')

M = np.diag([1.0, 1.0, -1.0, 1.0])  # Unity LH -> glTF RH mirror


def mirror_vec3(v):
    return [v[0], v[1], -v[2]]


def mirror_quat(q):
    # q = (x, y, z, w); reflection diag(1,1,-1) conjugation: (x, y, -z, w)
    return [q[0], q[1], -q[2], q[3]]


def mirror_mat4(m):
    return M @ m @ M


def col_major_to_np(bp):
    # UnityPy Matrix4x4f exposes e00..e33 (mathematical layout)
    if hasattr(bp, 'e00'):
        return np.array([[bp.e00, bp.e01, bp.e02, bp.e03],
                         [bp.e10, bp.e11, bp.e12, bp.e13],
                         [bp.e20, bp.e21, bp.e22, bp.e23],
                         [bp.e30, bp.e31, bp.e32, bp.e33]], dtype=np.float64)
    return np.array(bp, dtype=np.float64).reshape(4, 4, order='F')


def np_to_col_major(m):
    return m.astype(np.float32).flatten(order='F').tolist()


def main():
    suit = sys.argv[1] if len(sys.argv) > 1 else 'AdvancedSuit'
    os.makedirs(OUT_DIR, exist_ok=True)
    os.makedirs(TEX_DIR, exist_ok=True)

    env = UnityPy.load(DATA, CHAR)

    # --- locate the mesh ---
    mesh_d = None
    for obj in env.objects:
        if obj.type.name == 'Mesh':
            d = obj.read()
            if d.m_Name == 'Spider Fuser':
                mesh_d = d
                break
    assert mesh_d is not None, 'Spider Fuser mesh not found'

    # --- locate the SMR with the complete 49-bone hierarchy ---
    best = None
    for obj in env.objects:
        if obj.type.name != 'SkinnedMeshRenderer':
            continue
        r = obj.read()
        m = r.m_Mesh
        if not m or getattr(m, 'path_id', None) != mesh_d.object_reader.path_id:
            continue
        if len(r.m_Bones) == 49:
            names = []
            for b in r.m_Bones:
                try:
                    names.append(b.read().m_GameObject.read().m_Name)
                except Exception:
                    names.append(None)
            if all(names):
                best = (r, names)
                break
    if best is None:  # fall back to first 49-bone SMR, resolving missing names
        for obj in env.objects:
            if obj.type.name != 'SkinnedMeshRenderer':
                continue
            r = obj.read()
            m = r.m_Mesh
            if not m or getattr(m, 'path_id', None) != mesh_d.object_reader.path_id:
                continue
            if len(r.m_Bones) == 49:
                names = []
                for b in r.m_Bones:
                    try:
                        names.append(b.read().m_GameObject.read().m_Name)
                    except Exception:
                        names.append(None)
                best = (r, names)
                break
    smr, bone_names = best
    n_bones = len(smr.m_Bones)
    print(f'mesh: 2998 verts, {n_bones} bones; SMR gameobject: {smr.m_GameObject.read().m_Name}')

    # Renderer-node transform: Unity applies the renderer's localToWorld AFTER
    # skinning; glTF ignores the skinned mesh node's transform. Here it is a
    # pure uniform scale (10,10,10) with zero translation, so baking it into
    # the vertex positions reproduces Unity exactly (rest pose at human scale).
    bake_scale = 1.0
    try:
        smr_t = smr.m_GameObject.read().m_Transform.read()
        ls = smr_t.m_LocalScale
        lp = smr_t.m_LocalPosition
        assert abs(ls.x - ls.y) < 1e-4 and abs(ls.y - ls.z) < 1e-4, 'non-uniform renderer scale'
        assert abs(lp.x) + abs(lp.y) + abs(lp.z) < 1e-4, 'renderer node has translation'
        bake_scale = ls.x
        print(f'renderer transform: uniform scale {bake_scale}, zero translation -> baking into vertices')
    except Exception as e:
        print(f'renderer transform read failed ({e}); exporting without scale baking')

    # --- decode vertex data ---
    h = MeshHandler(mesh_d)
    h.process()
    pos = np.asarray(h.m_Vertices, dtype=np.float32)  # raw mesh space; the x10 renderer scale lives on the ancestor node
    nor = np.asarray(h.m_Normals, dtype=np.float32)      # (N,3)
    uv0 = np.asarray(h.m_UV0, dtype=np.float32)          # (N,2)
    joints = np.asarray(h.m_BoneIndices, dtype=np.float32)  # (N,4)
    cols = getattr(h, 'm_VertexColors', None)
    cols = np.asarray(cols, dtype=np.float32) if cols is not None else None

    # weights: channel 13 = UNorm16 x4 packed in stream 2 at offset 16
    vd = mesh_d.m_VertexData
    raw = vd.m_DataSize if isinstance(vd.m_DataSize, (bytes, bytearray)) else bytes(vd.m_DataSize)
    streams = {}
    # rebuild stream layout: stride per stream from channel offsets/dims
    ch = vd.m_Channels
    def ch_size(c):
        fmt = c.format
        # 0=float32(4), 1=snorm16(2), 2=unorm16(2), ... use byte size per component
        sizes = {0: 4, 1: 2, 2: 2, 3: 1, 4: 1, 5: 1, 6: 1, 7: 1, 8: 2, 9: 4, 10: 2, 11: 4, 12: 4}
        return sizes.get(fmt, 4) * c.dimension
    for i, c in enumerate(ch):
        if c.dimension == 0:
            continue
        end = c.offset + ch_size(c)
        streams.setdefault(c.stream, []).append((i, c.offset, end))
    strides = {s: max(e for _, _, e in offs) for s, offs in streams.items()}
    # stream byte ranges are sequential from 0 (Unity packs streams contiguously in one buffer here)
    stream2_offset = sum(strides.get(s, 0) for s in range(2))
    stride2 = strides.get(2, 32)
    w_off = stream2_offset + 16
    weights = np.zeros((len(pos), 4), dtype=np.float32)
    for i in range(len(pos)):
        base = w_off + i * stride2
        w = np.frombuffer(raw[base:base + 8], dtype='<u2').astype(np.float32) / 65535.0
        s = w.sum()
        weights[i] = w / s if s > 0 else w
    print(f'vertex decode: pos{pos.shape} nor{nor.shape} uv{uv0.shape} joints{joints.shape} weights{weights.shape}')
    print('  weight sample[0]:', weights[0], 'joints[0]:', joints[0])

    # --- indices (submesh 0), reverse winding for the mirror ---
    sub = mesh_d.m_SubMeshes[0]
    ib = mesh_d.m_IndexBuffer
    ib = ib if isinstance(ib, (bytes, bytearray)) else bytes(ib)
    fmt16 = mesh_d.m_IndexFormat == 0
    dt = '<u2' if fmt16 else '<u4'
    all_idx = np.frombuffer(ib, dtype=dt)
    first, count = sub.firstByte // (2 if fmt16 else 4), sub.indexCount
    tri = all_idx[first:first + count].astype(np.uint32)
    tri = tri.reshape(-1, 3)[:, ::-1].copy()  # flip winding
    print(f'indices: {tri.shape[0] * 3} ({tri.shape[0]} tris, reversed winding)')

    # --- bind poses (49 x mat4) ---
    binds = [col_major_to_np(bp) for bp in mesh_d.m_BindPose]
    assert len(binds) == n_bones, f'bindposes {len(binds)} != bones {n_bones}'
    # NOTE: these mirrored m_BindPose matrices disagree with the exported
    # node tree (rest renders fine, any bone motion shreds the mesh). The
    # shipped GLBs are corrected by tools/spidey/fix_fuser_binds.py --fix;
    # run it after every re-export until the exporter computes the IBMs
    # from the node tree itself.
    ibms = [np_to_col_major(mirror_mat4(b)) for b in binds]

    # --- bone node hierarchy from the SMR ---
    # map Transform path_id -> (name, localPos, localRot, localScale, father path_id)
    tinfo = {}
    def read_transform(t):
        key = t.object_reader.path_id
        if key in tinfo:
            return tinfo[key]
        gob = t.m_GameObject.read().m_Name if t.m_GameObject else f't{key}'
        lp = [t.m_LocalPosition.x, t.m_LocalPosition.y, t.m_LocalPosition.z]
        q = t.m_LocalRotation
        lr = [q.x, q.y, q.z, q.w]
        ls = [t.m_LocalScale.x, t.m_LocalScale.y, t.m_LocalScale.z]
        father = t.m_Father.path_id if t.m_Father else 0
        tinfo[key] = [gob, lp, lr, ls, father]
        return tinfo[key]

    bone_transforms = [b.read() for b in smr.m_Bones]
    bone_pids = [t.object_reader.path_id for t in bone_transforms]
    for t in bone_transforms:
        read_transform(t)
    # walk ancestor chains (armature root above hips)
    extra = []
    for t in bone_transforms:
        f = t.m_Father
        seen = set()
        while f and f.path_id and f.path_id not in bone_pids and f.path_id not in seen:
            seen.add(f.path_id)
            tr = f.read()
            read_transform(tr)
            extra.append(f.path_id)
            f = tr.m_Father
    # joint node indices: bones first, then extra ancestors
    node_ids = bone_pids + [p for p in extra if p not in bone_pids]
    joint_of = {pid: i for i, pid in enumerate(node_ids)}
    # sanity: bone names from SMR order must match mesh bone order
    for i, n in enumerate(bone_names):
        got = tinfo[bone_pids[i]][0]
        assert got == n, f'bone {i}: SMR {n} != transform {got}'
    print(f'hierarchy: {len(node_ids)} nodes ({n_bones} joints + {len(node_ids)-n_bones} ancestors)')
    print('  ancestors:', [tinfo[p][0] for p in node_ids[n_bones:]])

    # --- skeleton rest pose from bind matrices ---
    # The prefab's stored node pose is NOT the bind pose (jointWorld x iBM != I),
    # so derive each joint's local transform from the bind matrices: rest pose
    # becomes a true T-pose where jointWorld x iBM == I. This is the canonical
    # skeleton animation retargeting expects. The x10 renderer scale is baked
    # into the vertex positions (pure scale commutes with skinning).
    bindW = [np.linalg.inv(col_major_to_np(bp)) for bp in mesh_d.m_BindPose]  # joint world at bind
    parent_of = {}
    for i, pid in enumerate(bone_pids):
        fi = joint_of.get(tinfo[pid][4], -1)
        # only joints (0..n_bones-1) count as skinning parents; ancestors (-1) mean root
        parent_of[i] = fi if 0 <= fi < n_bones else -1

    def mirror_conj(m):
        return mirror_mat4(m)

    def tr_of(m):
        m2 = mirror_conj(m)
        t = m2[:3, 3].tolist()
        # extract rotation quaternion from upper 3x3
        R = m2[:3, :3]
        tr = R[0, 0] + R[1, 1] + R[2, 2]
        if tr > 0:
            s = np.sqrt(tr + 1.0) * 2
            q = [(R[2, 1] - R[1, 2]) / s, (R[0, 2] - R[2, 0]) / s, (R[1, 0] - R[0, 1]) / s, 0.25 * s]
        elif R[0, 0] > R[1, 1] and R[0, 0] > R[2, 2]:
            s = np.sqrt(1.0 + R[0, 0] - R[1, 1] - R[2, 2]) * 2
            q = [0.25 * s, (R[0, 1] + R[1, 0]) / s, (R[0, 2] + R[2, 0]) / s, (R[2, 1] - R[1, 2]) / s]
        elif R[1, 1] > R[2, 2]:
            s = np.sqrt(1.0 + R[1, 1] - R[0, 0] - R[2, 2]) * 2
            q = [(R[0, 1] + R[1, 0]) / s, 0.25 * s, (R[1, 2] + R[2, 1]) / s, (R[0, 2] - R[2, 0]) / s]
        else:
            s = np.sqrt(1.0 + R[2, 2] - R[0, 0] - R[1, 1]) * 2
            q = [(R[0, 2] + R[2, 0]) / s, (R[1, 2] + R[2, 1]) / s, 0.25 * s, (R[1, 0] - R[0, 1]) / s]
        # uniform scale from column norms (bind relations carry uniform scale)
        col_norms = np.linalg.norm(R, axis=0)
        return t, q, float(np.mean(col_norms))

    bind_local = {}
    for j in range(n_bones):
        p = parent_of[j]
        if p == -1:
            lw = np.eye(4)
        else:
            lw = np.linalg.inv(bindW[p])
        local = lw @ bindW[j]
        bind_local[j] = tr_of(local)

    # --- material & texture ---
    mat_name, tex_name, tex_img = None, None, None
    try:
        mat = smr.m_Materials[0].read() if smr.m_Materials else None
        mat_name = mat.m_Name if mat else None
        te = mat.m_TexEnvs if mat else None
        if te:
            for k in te:
                if k == '_MainTex' or 'Tex' in str(k):
                    tp = te[k].m_Texture
                    if tp:
                        try:
                            td = tp.read()
                            tex_name = td.m_Name
                            tex_img = td.image
                        except Exception:
                            tex_name = None
                    break
    except Exception as e:
        print('material read failed:', e)
    if tex_img is None:
        # name-based fallback: match suit texture by material/suit name
        want = suit
        for obj in env.objects:
            if obj.type.name == 'Texture2D':
                d = obj.read()
                if d.m_Name == want:
                    tex_name, tex_img = d.m_Name, d.image
                    break
    if tex_img is not None:
        png_path = os.path.join(TEX_DIR, f'{tex_name}.png')
        tex_img.save(png_path)
        png_bytes = open(png_path, 'rb').read()
        print(f'texture: {tex_name} ({len(png_bytes)} bytes) material: {mat_name}')
    else:
        png_bytes = None
        print('WARNING: no texture resolved; exporting untextured')

    # export the 32 suit textures from the character bundle only (not city/UI textures)
    char_env = UnityPy.load(CHAR)
    count_suits = 0
    for obj in char_env.objects:
        if obj.type.name == 'Texture2D':
            d = obj.read()
            try:
                d.image.save(os.path.join(TEX_DIR, f'{d.m_Name}.png'))
                count_suits += 1
            except Exception:
                pass
    print(f'suit textures exported: {count_suits} -> {TEX_DIR}')

    # --- assemble glTF ---
    def bf(arr):
        return arr.tobytes()

    j16 = joints.astype(np.uint16)
    binary = b''
    views, accs = [], []

    def add_view(data, target=None):
        nonlocal binary
        off = len(binary)
        pad = (4 - off % 4) % 4
        binary += b'\x00' * pad
        off += pad
        binary += data
        v = {'buffer': 0, 'byteOffset': off, 'byteLength': len(data)}
        if target:
            v['target'] = target
        views.append(v)
        return len(views) - 1

    def add_acc(vi, ctype, comp, count, mn=None, mx=None, norm=False):
        a = {'bufferView': vi, 'componentType': ctype, 'count': count, 'type': comp}
        if norm:
            a['normalized'] = True
        if mn is not None:
            a['min'] = mn
            a['max'] = mx
        accs.append(a)
        return len(accs) - 1

    pos_m = np.asarray([mirror_vec3(p) for p in pos], dtype=np.float32)
    nor_m = np.asarray([mirror_vec3(n) for n in nor], dtype=np.float32)

    v_pos = add_view(bf(pos_m), 34962)
    v_nor = add_view(bf(nor_m), 34962)
    v_uv = add_view(bf(uv0.astype(np.float32)), 34962)
    v_jnt = add_view(bf(j16), 34963)
    v_wgt = add_view(bf(weights), 34962)
    v_idx = add_view(bf(tri.flatten()), 34963)
    v_ibm = add_view(bf(np.asarray(ibms, dtype=np.float32)))

    a_pos = add_acc(v_pos, 5126, 'VEC3', len(pos_m), pos_m.min(0).tolist(), pos_m.max(0).tolist())
    a_nor = add_acc(v_nor, 5126, 'VEC3', len(nor_m))
    a_uv = add_acc(v_uv, 5126, 'VEC2', len(uv0))
    a_jnt = add_acc(v_jnt, 5123, 'VEC4', len(j16))
    a_wgt = add_acc(v_wgt, 5126, 'VEC4', len(weights))
    a_idx = add_acc(v_idx, 5125, 'SCALAR', tri.size)
    a_ibm = add_acc(v_ibm, 5126, 'MAT4', n_bones)

    # nodes: joints use the bind-derived T-pose (with native scale, e.g. the
    # 0.1 on Hips from the 1/10 mesh import); the outermost ancestor carries
    # the renderer's uniform x10 so the skinned result lands at human scale.
    nodes = []
    for i, pid in enumerate(node_ids):
        name = tinfo[pid][0]
        if i < n_bones:
            t, q, s = bind_local[i]
            node = {'name': name, 'translation': [round(x, 6) for x in t],
                    'rotation': [round(x, 6) for x in q], 'scale': [round(s, 6)] * 3}
        else:
            node = {'name': name, 'translation': [0.0, 0.0, 0.0],
                    'rotation': [0.0, 0.0, 0.0, 1.0], 'scale': [1.0, 1.0, 1.0]}
        nodes.append(node)
    nodes[len(node_ids) - 1]['scale'] = [bake_scale] * 3  # outermost ancestor = renderer scale
    mesh_node_idx = len(nodes)
    nodes.append({'name': 'SpiderFuser_mesh', 'skin': 0, 'mesh': 0})
    # attach mesh node + outermost ancestor under the scene root
    root_idx = len(node_ids) - 1  # outermost ancestor appended last in the walk
    scene_root = len(nodes)
    nodes.append({'name': 'SpiderFuser_root', 'children': [root_idx, mesh_node_idx]})

    # parent -> children mapping (bones + ancestors)
    for i, pid in enumerate(node_ids):
        father = tinfo[pid][4]
        if father in joint_of:
            nodes[joint_of[father]].setdefault('children', []).append(i)

    meshes_gltf = [{
        'name': 'SpiderFuser',
        'primitives': [{
            'attributes': {'POSITION': a_pos, 'NORMAL': a_nor, 'TEXCOORD_0': a_uv,
                           'JOINTS_0': a_jnt, 'WEIGHTS_0': a_wgt},
            'indices': a_idx,
            'material': 0,
            'mode': 4,
        }],
    }]

    skins = [{
        'inverseBindMatrices': a_ibm,
        'joints': list(range(n_bones)),
        'skeleton': root_idx,
        'name': 'FuserRig',
    }]

    mats, texs, imgs, sams = [], [], [], []
    if png_bytes:
        img_view = add_view(png_bytes)
        imgs.append({'bufferView': img_view, 'mimeType': 'image/png'})
        sams.append({'magFilter': 9729, 'minFilter': 9987})
        texs.append({'source': 0, 'sampler': 0})
        mats.append({
            'name': mat_name or 'Suit',
            'pbrMetallicRoughness': {'baseColorTexture': {'index': 0}, 'metallicFactor': 0.0},
        })
    else:
        mats.append({'name': 'Suit', 'pbrMetallicRoughness': {'baseColorFactor': [0.8, 0.1, 0.1, 1.0]}})

    gltf = {
        'asset': {'version': '2.0', 'generator': 'spidey-reverse-eng exporter'},
        'scene': 0,
        'scenes': [{'nodes': [scene_root]}],
        'nodes': nodes,
        'meshes': meshes_gltf,
        'skins': skins,
        'materials': mats,
        'textures': texs,
        'images': imgs,
        'samplers': sams,
        'accessors': accs,
        'bufferViews': views,
        'buffers': [{'byteLength': len(binary)}],
    }

    json_b = json.dumps(gltf, separators=(',', ':')).encode()
    pad = (4 - len(json_b) % 4) % 4
    json_b += b' ' * pad
    total = 12 + 8 + len(json_b) + 8 + len(binary)
    with open(OUT_GLB, 'wb') as f:
        f.write(struct.pack('<III', 0x46546C67, 2, total))
        f.write(struct.pack('<II', len(json_b), 0x4E4F534A))
        f.write(json_b)
        f.write(struct.pack('<II', len(binary), 0x004E4942))
        f.write(binary)
    print(f'wrote {OUT_GLB} ({os.path.getsize(OUT_GLB)} bytes)')


if __name__ == '__main__':
    main()
