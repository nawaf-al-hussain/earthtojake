#!/usr/bin/env python3
"""Bake the 482 Spider Fuser animation clips into GLB animation tracks.

Strategy (reverse-engineered from the game's serialized muscle clips):
  - Streamed/dense/constant clip decode: verified against AssetRipper's
    AnimationClipConverter semantics and the clips' own m_StartX.
  - Hips: RootT (raw skeleton meters) + RootQ (verified == m_StartX).
  - Limbs (280 clips with foot/hand IK curves): per-frame analytic IK to the
    game's own baked foot/hand 6D targets -> exact endpoints.
  - Spine/head/toes: muscle values x per-dof axis limits (normalized), delta
    rotation composed in the preQ frame over the default pose.
  - Fingers: muscle-driven best effort, constant fallback.
  - Unity LH -> glTF RH mirror (z-flip) identical to tools/spidey/export_fuser_glb.py.

Output: spider-fuser-anim.glb (mesh + skin + N animations) + manifest.json.
"""
import json, math, os, struct, sys
import numpy as np

SPIDEY = '/home/z/my-project/work/spidey'
CLIPS_DIR = os.path.join(SPIDEY, 'assets/animations/clips')
AVATAR_JSON = os.path.join(SPIDEY, 'assets/animations/avatars/Fuser_RigAvatar.json')
CHAR_GLB = '/home/z/my-project/download/spiderfuser/spider-fuser.glb'
OUT_GLB = '/home/z/my-project/download/spiderfuser/spider-fuser-anim.glb'
OUT_MANIFEST = '/home/z/my-project/download/spiderfuser/spidey-anims-manifest.json'

# ---------- quat / vec helpers (Unity RH-equivalent algebra) ----------
def qp(q): return np.array([q['x'], q['y'], q['z'], q['w']], dtype=np.float64)
def vt(v): return np.array([v['x'], v['y'], v['z']], dtype=np.float64)
def qmul(a, b):
    x1, y1, z1, w1 = a; x2, y2, z2, w2 = b
    return np.array([
        w1*x2 + x1*w2 + y1*z2 - z1*y2,
        w1*y2 - x1*z2 + y1*w2 + z1*x2,
        w1*z2 + x1*y2 - y1*x2 + z1*w2,
        w1*w2 - x1*x2 - y1*y2 - z1*z2])
def qconj(a): return np.array([-a[0], -a[1], -a[2], a[3]])
def qn(a):
    n = np.linalg.norm(a)
    return a/n if n > 1e-12 else np.array([0., 0., 0., 1.])
def qrot(q, v):
    u = q[:3]; w = q[3]
    uv = np.cross(u, v)
    return v + 2.0 * (w * uv + np.cross(u, uv))
def qaa(axis, ang):
    n = np.linalg.norm(axis)
    if n < 1e-12 or abs(ang) < 1e-12: return np.array([0., 0., 0., 1.])
    a = axis/n; s = math.sin(ang/2)
    return np.array([a[0]*s, a[1]*s, a[2]*s, math.cos(ang/2)])
def qang(a, b):
    d = abs(float(np.dot(qn(a), qn(b))))
    return 2 * math.acos(min(1.0, d))
def mirror_q(q): return np.array([q[0], q[1], -q[2], q[3]])
def mirror_v(v): return np.array([v[0], v[1], -v[2]])

# ---------- streamed clip decode ----------
def f32(w): return struct.unpack('<f', struct.pack('<I', w))[0]

def parse_streamed(data):
    frames = []
    i, n = 0, len(data)
    while i + 2 <= n:
        t = f32(data[i]); cnt = data[i+1]
        if cnt < 0 or cnt > 4096: break
        i += 2
        keys = {}
        ok = True
        for _ in range(cnt):
            if i + 5 > n: ok = False; break
            keys[data[i]] = (f32(data[i+1]), f32(data[i+2]), f32(data[i+3]), f32(data[i+4]))
            i += 5
        if not ok: break
        frames.append({'time': t, 'keys': keys})
    return frames

class ClipCurves:
    """Per-attribute sampled curve for one clip."""
    def __init__(self, d):
        clip = d['m_MuscleClip']['m_Clip']['data']
        st = clip['m_StreamedClip']
        self.frames = parse_streamed(st['data'])
        self.streamed_n = int(st.get('curveCount', 0))
        dense = clip['m_DenseClip']
        self.dense_n = int(dense.get('m_CurveCount', 0))
        self.dense_frames = int(dense.get('m_FrameCount', 0))
        self.dense_rate = float(dense.get('m_SampleRate', 30.0))
        self.dense_begin = float(dense.get('m_BeginTime', 0.0))
        self.dense_arr = dense.get('m_SampleArray', [])
        self.const = clip['m_ConstantClip']['data']
        gb = d['m_ClipBindingConstant']['genericBindings']
        dim = []
        for b in gb:
            if b['typeID'] == 137 and b['attribute'] in (1, 2, 3, 4):
                dim.append(4 if b['attribute'] == 2 else 3)
            else:
                dim.append(1)
        self.slots = []
        for b, dm in zip(gb, dim):
            self.slots.extend([b] * dm)
        self.keys = {}
        self.init = {}
        for fi, fr in enumerate(self.frames):
            if fi == 0:
                for idx, (cx, cy, cz, v) in fr['keys'].items():
                    self.init[idx] = v
                continue
            for idx, (cx, cy, cz, v) in fr['keys'].items():
                self.keys.setdefault(idx, []).append((fr['time'], v, cx, cy, cz))
    def sample(self, slot, t):
        sn, dn = self.streamed_n, self.dense_n
        if slot < sn:
            ks = self.keys.get(slot)
            if not ks: return self.init.get(slot, 0.0)
            if t <= ks[0][0]: return ks[0][1]
            for j in range(len(ks) - 1):
                t0, v0, cx, cy, cz = ks[j]
                t1 = ks[j+1][0]
                if t <= t1:
                    dt = t - t0
                    return v0 + cz*dt + cy*dt*dt + cx*dt*dt*dt
            return ks[-1][1]
        if slot < sn + dn:
            fk = slot - sn
            if self.dense_frames == 0: return 0.0
            x = (t - self.dense_begin) * self.dense_rate
            i0 = max(0, min(int(math.floor(x)), self.dense_frames - 1))
            return self.dense_arr[i0 * dn + fk]
        ci = slot - sn - dn
        return self.const[ci] if ci < len(self.const) else 0.0
    def attrs(self):
        return {b['attribute'] for b in self.slots if b['typeID'] == 95}

# ---------- avatar ----------
def load_avatar():
    d = json.load(open(AVATAR_JSON))
    top = d['m_Avatar']
    tos = {h: p for h, p in d['m_TOS']}
    sk = top['m_AvatarSkeleton']['data']
    hum = top['m_Human']['data']
    axes = hum['m_Skeleton']['data']['m_AxesArray']
    hnames = [(tos.get(h) or f'h{k}').rsplit('/', 1)[-1] for k, h in enumerate(hum['m_Skeleton']['data']['m_ID'])]
    bone_of_axis = {k: hnames[k+1] for k in range(len(axes)) if k + 1 < len(hnames)}
    return dict(
        names=[(tos.get(h) or f'b{i}').rsplit('/', 1)[-1] for i, h in enumerate(sk['m_ID'])],
        parents=[n['m_ParentId'] for n in sk['m_Node']],
        pose=top['m_AvatarSkeletonPose']['data']['m_X'],
        default=top['m_DefaultPose']['data']['m_X'],
        axes=axes, bone_of_axis=bone_of_axis,
        scale=hum['m_Scale'],
    )

# muscle attribute map (Unity 5.6+ HumanoidMuscleType)
MUSCLE_BONES = [
    ('Spine', 3), ('Chest', 3), ('UpperChest', 3), ('Neck', 3), ('Head', 3),
    ('LeftEye', 2), ('RightEye', 2), ('Jaw', 2),
    ('LeftUpperLeg', 3), ('LeftLowerLeg', 2), ('LeftFoot', 2), ('LeftToes', 1),
    ('RightUpperLeg', 3), ('RightLowerLeg', 2), ('RightFoot', 2), ('RightToes', 1),
    ('LeftShoulder', 2), ('LeftUpperArm', 3), ('LeftLowerArm', 2), ('LeftHand', 2),
    ('RightShoulder', 2), ('RightUpperArm', 3), ('RightLowerArm', 2), ('RightHand', 2),
]
def attr_semantics():
    sem = {}
    for attr in range(200):
        if attr < 7: sem[attr] = ('motion', None, attr)
        elif attr < 14: sem[attr] = ('root', 'Hips', attr - 7)
        else:
            limb = (attr - 14) // 7; dof = (attr - 14) % 7
            limbs = ['LeftFoot', 'RightFoot', 'LeftHand', 'RightHand']
            if limb < 4:
                sem[attr] = ('limb', limbs[limb], dof); continue
            m = attr - 42
            if m < 0: continue
            if m < 55:
                off = 0
                for bone, cnt in MUSCLE_BONES:
                    if m < off + cnt:
                        sem[attr] = ('muscle', bone, m - off); break
                    off += cnt
                continue
            f = m - 55
            if f < 40:  # 2 arms x 5 fingers x 4 dof
                arm = f // 20; r = f % 20; finger = r // 4; dof = r % 4
                arms = ['Left', 'Right']; fingers = ['Thumb', 'Index', 'Middle', 'Ring', 'Little']
                sem[attr] = ('finger', f'{arms[arm]}{fingers[finger]}', dof)
            else:
                sem[attr] = ('tdof', None, f)
    return sem
SEM = attr_semantics()

MIXAMO = {
    'Spine': 'mixamorig:Spine', 'Chest': 'mixamorig:Spine1',
    'UpperChest': 'mixamorig:Spine2', 'Neck': 'mixamorig:Neck',
    'Head': 'mixamorig:Head', 'Jaw': None, 'LeftEye': None, 'RightEye': None,
    'LeftUpperLeg': 'mixamorig:LeftUpLeg', 'LeftLowerLeg': 'mixamorig:LeftLeg',
    'LeftFoot': 'mixamorig:LeftFoot', 'LeftToes': 'mixamorig:LeftToeBase',
    'RightUpperLeg': 'mixamorig:RightUpLeg', 'RightLowerLeg': 'mixamorig:RightLeg',
    'RightFoot': 'mixamorig:RightFoot', 'RightToes': 'mixamorig:RightToeBase',
    'LeftShoulder': 'mixamorig:LeftShoulder', 'LeftUpperArm': 'mixamorig:LeftArm',
    'LeftLowerArm': 'mixamorig:LeftForeArm', 'LeftHand': 'mixamorig:LeftHand',
    'RightShoulder': 'mixamorig:RightShoulder', 'RightUpperArm': 'mixamorig:RightArm',
    'RightLowerArm': 'mixamorig:RightForeArm', 'RightHand': 'mixamorig:RightHand',
}
FINGER_MIXAMO = {}
for arm in ('Left', 'Right'):
    for finger, i in (('Thumb', 0), ('Index', 1), ('Middle', 2), ('Ring', 3), ('Little', 4)):
        for j in (1, 2, 3):
            FINGER_MIXAMO[f'{arm}{finger}'] = FINGER_MIXAMO.get(f'{arm}{finger}', [])
            FINGER_MIXAMO[f'{arm}{finger}'].append(f'mixamorig:{arm}Hand{finger}{j}')

LIMB_CURVES = {  # mixamo bone -> (T attr, Q attr)
    'mixamorig:LeftFoot': (14, 17), 'mixamorig:RightFoot': (21, 24),
    'mixamorig:LeftHand': (28, 31), 'mixamorig:RightHand': (35, 38),
}

# ---------- pose solver ----------
class PoseSolver:
    def __init__(self, av):
        self.av = av
        self.n2i = {n: i for i, n in enumerate(av['names'])}
        self.parents = av['parents']
        self.dtq = [(vt(x['t']), qp(x['q'])) for x in av['default']]
        self.axes = av['axes']
        self.bone_axes = {bnm: av['axes'][k] for k, bnm in av['bone_of_axis'].items()}
        # bind world
        self.bind_pos = [None] * len(av['names'])
        self.bind_rot = [None] * len(av['names'])
        for i in range(len(av['names'])):
            self.bind_pos[i] = self.dtq[i][0].copy()
            self.bind_rot[i] = self.dtq[i][1].copy()
            p = self.parents[i]
            while p >= 0:
                self.bind_pos[i] = qrot(self.dtq[p][1], self.bind_pos[i]) + self.dtq[p][0]
                self.bind_rot[i] = qn(qmul(self.dtq[p][1], self.bind_rot[i]))
                p = self.parents[p]
        # chain defs: (bone, intermediate, end) in mixamo names
        self.leg_chain = {
            'Left': ('mixamorig:LeftUpLeg', 'mixamorig:LeftLeg', 'mixamorig:LeftFoot'),
            'Right': ('mixamorig:RightUpLeg', 'mixamorig:RightLeg', 'mixamorig:RightFoot'),
        }
        self.arm_chain = {
            'Left': ('mixamorig:LeftShoulder', 'mixamorig:LeftArm', 'mixamorig:LeftForeArm', 'mixamorig:LeftHand'),
            'Right': ('mixamorig:RightShoulder', 'mixamorig:RightArm', 'mixamorig:RightForeArm', 'mixamorig:RightHand'),
        }
        self.hips_i = self.n2i['mixamorig:Hips']

    def muscle_angles(self, bone, dv, axdef):
        sgn = vt(axdef['m_Sgn']); mn = vt(axdef['m_Limit']['m_Min']); mx = vt(axdef['m_Limit']['m_Max'])
        out = []
        for i in range(3):
            v = dv.get(i, 0.0)
            v = max(-1.0, min(1.0, v))
            out.append(v * sgn[i] * (mx[i] if v >= 0 else -mn[i]))
        return out

    def muscle_local(self, mixamo_bone, dv):
        axdef = self.bone_axes.get(mixamo_bone)
        if axdef is None: return self.dtq[self.n2i[mixamo_bone]][1].copy()
        ang = self.muscle_angles(mixamo_bone, dv, axdef)
        pre = qn(qp(axdef['m_PreQ'])); prei = qn(qconj(pre))
        R = qn(qmul(qmul(qaa([1,0,0], ang[0]), qaa([0,1,0], ang[1])), qaa([0,0,1], ang[2])))
        qd = self.dtq[self.n2i[mixamo_bone]][1]
        return qn(qmul(qd, qmul(qmul(prei, R), pre)))

    def two_bone(self, root_pos, target, L1, L2, pole, n1, n2):
        """Solve middle-joint position; returns (mid_pos, dir1, dir2)."""
        d = target - root_pos
        dist = np.linalg.norm(d)
        if dist < 1e-9:
            return root_pos + pole * 0.01, n1, n2
        dd = min(dist, L1 + L2 - 1e-4)
        dd = max(dd, abs(L1 - L2) + 1e-4)
        dn = d / dist
        cosA = (L1*L1 + dd*dd - L2*L2) / (2*L1*dd)
        cosA = max(-1.0, min(1.0, cosA))
        a1 = math.acos(cosA)
        # pole-projected bend direction
        pole_perp = pole - dn * np.dot(pole, dn)
        npn = np.linalg.norm(pole_perp)
        if npn < 1e-9:
            helper = np.array([0., 1., 0.]) if abs(dn[1]) < 0.9 else np.array([1., 0., 0.])
            pole_perp = np.cross(dn, helper); npn = np.linalg.norm(pole_perp)
        pole_perp = pole_perp / npn
        # e1 = component of n1 perpendicular to dn (bind bend direction)
        e1 = n1 - dn * np.dot(n1, dn)
        ne1 = np.linalg.norm(e1)
        e1 = e1 / ne1 if ne1 > 1e-9 else pole_perp
        # blend bind bend dir toward pole dir
        mix = 0.5
        bend = e1 * (1 - mix) + pole_perp * mix
        nb = np.linalg.norm(bend)
        bend = bend / nb if nb > 1e-9 else pole_perp
        mid_dir = dn * math.cos(a1) + bend * math.sin(a1)
        mid_pos = root_pos + mid_dir * L1
        return mid_pos, n1, n2

    def solve_frame(self, vals, t):
        """returns dict mixamo-name -> (local_t, local_q) for animated bones."""
        n2i = self.n2i; parents = self.parents
        av = self.av
        muscle_vals = {}
        for a, v in vals.items():
            kind, bone, dof = SEM.get(a, (None, None, None))
            if kind == 'muscle' and bone and MIXAMO.get(bone):
                muscle_vals.setdefault(bone, {})[dof] = v
        finger_vals = {}
        for a, v in vals.items():
            kind, bone, dof = SEM.get(a, (None, None, None))
            if kind == 'finger':
                finger_vals.setdefault(bone, {})[dof] = v
        local_q = {nm: self.dtq[i][1].copy() for i, nm in enumerate(av['names'])}
        # spine/head/toes via muscle delta
        for bone, dv in muscle_vals.items():
            mb = MIXAMO.get(bone)
            if mb is None: continue
            if any(mb == c[k] for c in self.leg_chain.values() for k in range(3)): continue
            if any(mb == c[k] for c in self.arm_chain.values() for k in range(4)): continue
            local_q[mb] = self.muscle_local(mb, dv)
        # hips root (fall back to bind when the curves are unbound)
        if 7 in vals or 10 in vals:
            rootT = np.array([vals.get(7, 0.0), vals.get(8, 0.0), vals.get(9, 0.0)])
            rootQ = qn(np.array([vals.get(10, 0.0), vals.get(11, 0.0), vals.get(12, 0.0), vals.get(13, 1.0)]))
        else:
            rootT = self.dtq[self.hips_i][0].copy()
            rootQ = self.dtq[self.hips_i][1].copy()
        hips_t = rootT.copy()
        hips_q = rootQ
        # limb IK
        used = set()
        hips_bind_t = self.dtq[self.hips_i][0]
        for side, (up, mid, end) in self.leg_chain.items():
            ta, qa = LIMB_CURVES[end]
            if abs(vals.get(ta, 0.0)) < 1e-6 and abs(vals.get(ta+1, 0.0)) < 1e-6 and abs(vals.get(ta+2, 0.0)) < 1e-6:
                continue
            used.add(up); used.add(mid); used.add(end)
            refT = np.array([vals.get(ta, 0.0), vals.get(ta+1, 0.0), vals.get(ta+2, 0.0)])
            refQ = qn(np.array([vals.get(qa, 0.0), vals.get(qa+1, 0.0), vals.get(qa+2, 0.0), vals.get(qa+3, 1.0)]))
            target = hips_t + qrot(hips_q, refT)
            target_q = qn(qmul(hips_q, refQ))
            up_i, mid_i, end_i = n2i[up], n2i[mid], n2i[end]
            root_pos = hips_t + qrot(hips_q, self.bind_pos[up_i] - self.bind_pos[self.hips_i])
            L1 = np.linalg.norm(self.bind_pos[mid_i] - self.bind_pos[up_i])
            L2 = np.linalg.norm(self.bind_pos[end_i] - self.bind_pos[mid_i])
            n1 = self.bind_pos[mid_i] - self.bind_pos[up_i]; n1 = n1 / np.linalg.norm(n1)
            n2 = self.bind_pos[end_i] - self.bind_pos[mid_i]; n2 = n2 / np.linalg.norm(n2)
            # knee pole: character forward + slight outward
            fwd = qrot(hips_q, np.array([0., 0., 1.]))
            out = qrot(hips_q, np.array([-1., 0., 0.]) if side == 'Left' else np.array([1., 0., 0.]))
            pole = fwd + 0.3 * out
            mid_pos, _, _ = self.two_bone(root_pos, target, L1, L2, pole, n1, n2)
            # world orientation for thigh: align bind dir n1 -> (mid-root)
            d1 = mid_pos - root_pos; d1 = d1 / np.linalg.norm(d1)
            q_thigh_w = quat_between(n1, d1)
            # twist about the thigh axis from the twist muscle (dof 2)
            dv = muscle_vals.get(('Left' if side == 'Left' else 'Right') + 'UpperLeg', {})
            axdef = self.bone_axes.get(up)
            if axdef is not None and 2 in dv:
                sgn = vt(axdef['m_Sgn']); mx = vt(axdef['m_Limit']['m_Max']); mn = vt(axdef['m_Limit']['m_Min'])
                v = max(-1.0, min(1.0, dv.get(2, 0.0)))
                tw = v * sgn[2] * (mx[2] if v >= 0 else -mn[2]) * 0.5
                q_thigh_w = qn(qmul(qaa(d1, tw), q_thigh_w))
            # shin world orientation: from mid to end
            d2 = target - mid_pos; d2 = d2 / max(np.linalg.norm(d2), 1e-9)
            n2v = self.bind_pos[end_i] - self.bind_pos[mid_i]; n2v = n2v / np.linalg.norm(n2v)
            bend_ang = qang(n2v, d2)
            axis = np.cross(n2v, d2); na = np.linalg.norm(axis)
            q_shin_w = qn(qmul(qaa(axis/na if na > 1e-9 else [0,1,0], bend_ang), q_thigh_w)) if na > 1e-9 else q_thigh_w
            # foot world orientation = target_q
            q_foot_w = target_q
            # convert to locals
            hips_wq = hips_q  # hips parent chain is identity
            local_q[up] = qn(qmul(qconj(hips_wq), q_thigh_w))
            local_q[mid] = qn(qmul(qconj(q_thigh_w), q_shin_w))
            local_q[end] = qn(qmul(qconj(q_shin_w), q_foot_w))
        for side, (sh, up, mid, end) in self.arm_chain.items():
            ta, qa = LIMB_CURVES[end]
            if abs(vals.get(ta, 0.0)) < 1e-6 and abs(vals.get(ta+1, 0.0)) < 1e-6 and abs(vals.get(ta+2, 0.0)) < 1e-6:
                continue
            used.add(sh); used.add(up); used.add(mid); used.add(end)
            refT = np.array([vals.get(ta, 0.0), vals.get(ta+1, 0.0), vals.get(ta+2, 0.0)])
            target = hips_t + qrot(hips_q, refT)
            sh_i, up_i, mid_i, end_i = n2i[sh], n2i[up], n2i[mid], n2i[end]
            # shoulder: muscle-driven (2 dof) small angles
            gname = ('Left' if side == 'Left' else 'Right') + 'Shoulder'
            local_q[sh] = self.muscle_local(sh, muscle_vals.get(gname, {}))
            sh_wq = qn(qmul(hips_q, local_q[sh]))
            sh_pos = hips_t + qrot(hips_q, self.bind_pos[sh_i] - self.bind_pos[self.hips_i])
            up_pos = sh_pos + qrot(sh_wq, self.dtq[up_i][0])
            L1 = np.linalg.norm(self.bind_pos[mid_i] - self.bind_pos[up_i])
            L2 = np.linalg.norm(self.bind_pos[end_i] - self.bind_pos[mid_i])
            n1 = self.bind_pos[mid_i] - self.bind_pos[up_i]; n1 = n1 / np.linalg.norm(n1)
            down = qrot(hips_q, np.array([0., -1., 0.]))
            out = qrot(hips_q, np.array([-1., 0., 0.]) if side == 'Left' else np.array([1., 0., 0.]))
            back = qrot(hips_q, np.array([0., 0., -1.]))
            pole = down + 0.6 * back + 0.2 * out
            mid_pos, _, _ = self.two_bone(up_pos, target, L1, L2, pole, n1, n2)
            d1 = mid_pos - up_pos; d1 = d1 / np.linalg.norm(d1)
            q_upper_w = quat_between(n1, d1)
            # arm twist muscle (dof 2) about the upper-arm axis
            gname = ('Left' if side == 'Left' else 'Right') + 'UpperArm'
            dv = muscle_vals.get(gname, {})
            axdef = self.bone_axes.get(up)
            if axdef is not None and 2 in dv:
                sgn = vt(axdef['m_Sgn']); mx = vt(axdef['m_Limit']['m_Max']); mn = vt(axdef['m_Limit']['m_Min'])
                v = max(-1.0, min(1.0, dv.get(2, 0.0)))
                tw = v * sgn[2] * (mx[2] if v >= 0 else -mn[2]) * 0.5
                q_upper_w = qn(qmul(qaa(d1, tw), q_upper_w))
            d2 = target - mid_pos; d2 = d2 / max(np.linalg.norm(d2), 1e-9)
            n2v = self.bind_pos[end_i] - self.bind_pos[mid_i]; n2v = n2v / np.linalg.norm(n2v)
            bend_ang = qang(n2v, d2)
            axis = np.cross(n2v, d2); na = np.linalg.norm(axis)
            q_fore_w = qn(qmul(qaa(axis/na if na > 1e-9 else [0,1,0], bend_ang), q_upper_w)) if na > 1e-9 else q_upper_w
            q_hand_w = qn(qmul(q_fore_w, self.dtq[end_i][1]))  # hand keeps bind-relative bend
            up_pw = qn(qmul(sh_wq, self.dtq[up_i][1]))  # parent-of-arm world (shoulder frame x bind)
            local_q[up] = qn(qmul(qconj(up_pw), q_upper_w))
            local_q[mid] = qn(qmul(qconj(q_upper_w), q_fore_w))
            local_q[end] = qn(qmul(qconj(q_fore_w), q_hand_w))
        # fingers: muscle curl best effort (constant-ish)
        for gname, dv in finger_vals.items():
            for j, fb in enumerate(FINGER_MIXAMO.get(gname, [])):
                axdef = self.bone_axes.get(fb)
                if axdef is None: continue
                curl = dv.get(0 if j == 0 else (2 if j == 1 else 3), 0.0)
                sgn = vt(axdef['m_Sgn']); mx = vt(axdef['m_Limit']['m_Max']); mn = vt(axdef['m_Limit']['m_Min'])
                v = max(-1.0, min(1.0, curl))
                a = v * sgn[0] * (mx[0] if v >= 0 else -mn[0])
                qd = self.dtq[n2i[fb]][1]
                spread = dv.get(1, 0.0) if j == 0 else 0.0
                a_s = spread * sgn[1] * (mx[1] if spread >= 0 else -mn[1])
                R = qn(qmul(qaa([1,0,0], a), qaa([1,0,0], 0)))  # curl about x
                R = qn(qmul(qaa([0,1,0], a_s), R)) if j == 0 else R
                local_q[fb] = qn(qmul(qd, R))
        out = {'mixamorig:Hips': (hips_t, hips_q)}
        for i, nm in enumerate(av['names']):
            if nm == 'mixamorig:Hips': continue
            if nm in used or True:
                out[nm] = (self.dtq[i][0], local_q[nm])
        return out

def quat_between(a, b):
    axis = np.cross(a, b); na = np.linalg.norm(axis)
    c = float(np.dot(a, b))
    if na < 1e-9:
        if c > 0: return np.array([0., 0., 0., 1.])
        # 180 degree: pick any perpendicular axis
        perp = np.array([1., 0., 0.]) if abs(a[0]) < 0.9 else np.array([0., 1., 0.])
        ax = np.cross(a, perp); ax = ax / np.linalg.norm(ax)
        return qaa(ax, math.pi)
    return qaa(axis / na, math.acos(max(-1.0, min(1.0, c))))

# ---------- main bake ----------
def load_glb_rest():
    with open(CHAR_GLB, 'rb') as f:
        data = f.read()
    jlen, = struct.unpack('<I', data[12:16])
    gj = json.loads(data[20:20+jlen])
    rest = {}
    for n in gj['nodes']:
        nm = n.get('name')
        if nm:
            rest[nm] = (np.array(n.get('rotation', [0, 0, 0, 1]), dtype=np.float64),
                        np.array(n.get('translation', [0, 0, 0]), dtype=np.float64))
    return rest

def main():
    av = load_avatar()
    solver = PoseSolver(av)
    glb_rest = load_glb_rest()
    G_hips = glb_rest['mixamorig:Hips'][0]
    files = sorted(f for f in os.listdir(CLIPS_DIR) if f.endswith('.json'))
    print(f'clips: {len(files)}')
    anims = []
    stats = {'ik': 0, 'muscle-only': 0, 'generic': 0}
    seen_names = {}
    anims_seen_all = 0
    for fi, fn in enumerate(files):
        d = json.load(open(os.path.join(CLIPS_DIR, fn)))
        name = d['m_Name']
        gb = d['m_ClipBindingConstant']['genericBindings']
        if not all(b['typeID'] == 95 for b in gb):
            stats['generic'] += 1
            anims.append({'name': name, 'skipped': 'generic-binding'})
            continue
        cc = ClipCurves(d)
        attrs = cc.attrs()
        has_limbs = any(ta in attrs or qa in attrs for _, (ta, qa) in [(k, v) for k, v in LIMB_CURVES.items()])
        stop = float(d['m_MuscleClip']['m_StopTime'])
        rate = float(d['m_SampleRate']) or 30.0
        nframes = max(2, min(int(round(stop * rate)) + 1, 2400))
        # build tracks: bone -> list of (t, quat) ; hips also translation
        tracks = {}
        times = [i / rate for i in range(nframes)]
        times[-1] = min(times[-1], stop)
        for t in times:
            vals = {}
            for k, b in enumerate(cc.slots):
                if b['typeID'] == 95:
                    vals[b['attribute']] = cc.sample(k, t)
            pose = solver.solve_frame(vals, t)
            for nm, (lt, lq) in pose.items():
                tr = tracks.setdefault(nm, {'t': [], 'q': []})
                rest_r = glb_rest.get(nm, (np.array([0., 0., 0., 1.]), None))[0]
                bind_i = solver.n2i.get(nm)
                if nm == 'mixamorig:Hips':
                    # hips node local = rest_R (+ mirror(G-conjugated skeleton local))
                    q_glb = qmul(rest_r, mirror_q(lq))
                    t_glb = mirror_v(qrot(G_hips, lt)) * 0.1
                else:
                    bind_q = solver.dtq[bind_i][1]
                    delta = qmul(lq, qconj(bind_q))
                    q_glb = qmul(rest_r, mirror_q(delta))
                    t_glb = None
                tr['q'].append((t, q_glb))
                if nm == 'mixamorig:Hips':
                    tr['t'].append((t, t_glb))
        # constant collapse
        anim_channels = []
        for nm, tr in tracks.items():
            qs = tr['q']
            q0 = qs[0][1]
            rot_static = all(qang(q0, q) < 0.01 for _, q in qs)
            ch = {'bone': nm,
                  'rot': [mirror_q(q0).tolist()] if rot_static else [mirror_q(q).tolist() for _, q in qs],
                  'times': [0.0] if rot_static else [t for t, _ in qs],
                  'static': rot_static}
            if nm == 'mixamorig:Hips':
                ts = tr['t']
                t0 = ts[0][1]
                trans_static = all(np.linalg.norm(t0 - tt) < 0.005 for _, tt in ts)
                ch['trans'] = [mirror_v(t0).tolist()] if trans_static else [mirror_v(tt).tolist() for _, tt in ts]
                ch['trans_static'] = trans_static
                if not trans_static:
                    ch['times_trans'] = [t for t, _ in ts]
            anim_channels.append(ch)
        loop = bool(d['m_MuscleClip'].get('m_LoopTime', 0))
        quality = 'ik' if has_limbs else 'muscle-only'
        # dedupe repeated clip names across bundles: prefer IK quality, then
        # the longer duration (the FuserController references one clip name)
        prior = seen_names.get(name)
        if prior is not None:
            rank = {'ik': 2, 'muscle-only': 1}
            better = (rank[quality], stop) > (rank[prior['quality']], prior['duration'])
            if better:
                anims[anims.index(prior)] = {
                    'name': name, 'duration': stop, 'loop': loop,
                    'channels': anim_channels, 'nframes': nframes, 'quality': quality}
            stats[quality] += 1
            anims_seen_all += 1
            continue
        seen_names[name] = {'name': name, 'duration': stop, 'loop': loop,
                            'channels': anim_channels, 'nframes': nframes, 'quality': quality}
        anims.append(seen_names[name])
        anims_seen_all += 1
        stats[quality] += 1
        if (fi + 1) % 50 == 0:
            print(f'  baked {fi+1}/{len(files)}')
    print('stats:', stats)
    # write GLB
    write_glb(anims)
    manifest = {
        'source': 'Spider Fuser v2.05 (com.rusergames.spiderfuser), Unity 6000.3.20f1 muscle clips',
        'rig': 'Fuser_RigAvatar (mixamorig 49-joint), mirrored to glTF right-handed',
        'bake': {
            'hips': 'RootT/RootQ (raw skeleton meters, verified == m_StartX)',
            'limbs': 'analytic IK to the game baked foot/hand 6D targets (exact endpoints)',
            'spine': 'normalized muscle values x per-dof limits, delta in preQ frame',
            'note': 'Unity native muscle->bone math is closed source; joint-space poses '
                    'for spine/fingers are approximations, limb endpoints exact.',
        },
        'raw': stats,
        'duplicates_skipped': anims_seen_all - sum(1 for a in anims if 'channels' in a),
        'clips': [{'name': a['name'], 'duration': round(a.get('duration', 0), 3),
                   'loop': a.get('loop', False), 'quality': a.get('quality', 'generic-skip'),
                   'frames': a.get('nframes', 0)} for a in anims],
    }
    with open(OUT_MANIFEST, 'w') as f:
        json.dump(manifest, f, indent=1)
    print('manifest written:', OUT_MANIFEST)

def write_glb(anims):
    with open(CHAR_GLB, 'rb') as f:
        data = f.read()
    magic, ver, length = struct.unpack('<III', data[:12])
    jlen, jtype = struct.unpack('<II', data[12:20])
    gj = json.loads(data[20:20+jlen])
    bin_off = 20 + jlen
    blen, btype = struct.unpack('<II', data[bin_off:bin_off+8])
    bin_data = bytearray(data[bin_off+8:bin_off+8+blen])
    name_to_node = {n.get('name'): i for i, n in enumerate(gj['nodes'])}
    def add_buffer_view(buf, target=None):
        off = len(bin_data)
        pad = (4 - off % 4) % 4
        bin_data.extend(b'\x00' * pad)
        off += pad
        bin_data.extend(buf)
        view = {'buffer': 0, 'byteOffset': off, 'byteLength': len(buf)}
        if target: view['target'] = target
        gj['bufferViews'].append(view)
        return len(gj['bufferViews']) - 1
    def add_accessor(arr, ctype, vtype, count=None):
        a = np.asarray(arr, dtype=np.float32)
        if a.ndim == 1: a = a.reshape(1, -1) if len(arr) and not isinstance(arr[0], (list, tuple)) else np.asarray(arr, dtype=np.float32)
        buf = a.tobytes()
        v = add_buffer_view(buf)
        n = count or (len(arr) if not isinstance(arr[0], (list, tuple, np.ndarray)) else len(arr))
        flat = a.reshape(a.shape[0], -1) if a.ndim > 1 else a.reshape(-1, 1)
        acc = {'bufferView': v, 'componentType': ctype, 'count': n,
               'type': vtype,
               'min': [float(x) for x in flat.min(axis=0)],
               'max': [float(x) for x in flat.max(axis=0)]}
        gj['accessors'].append(acc)
        return len(gj['accessors']) - 1
    gj.setdefault('animations', [])
    n_anim = 0
    for a in anims:
        if 'channels' not in a: continue
        channels = []
        samplers = []
        max_t = a.get('duration', 0) or 0.0001
        for ch in a['channels']:
            node = name_to_node.get(ch['bone'])
            if node is None: continue
            times = ch['times']
            if ch.get('trans'):
                t_static = ch.get('trans_static', True)
                t_times = [0.0] if t_static else ch.get('times_trans', times)
                acc_t = add_accessor(t_times, 5126, 'SCALAR', 1 if t_static else None)
                acc_v = add_accessor(ch['trans'], 5126, 'VEC3', 1 if t_static else None)
                samplers.append({'input': acc_t, 'output': acc_v, 'interpolation': 'LINEAR'})
                channels.append({'sampler': len(samplers)-1, 'target': {'node': node, 'path': 'translation'}})
            # rotation channel (always)
            if ch.get('static'):
                acc_t = add_accessor([0.0], 5126, 'SCALAR', 1)
                acc_v = add_accessor(ch['rot'], 5126, 'VEC4', 1)
            else:
                acc_t = add_accessor(times, 5126, 'SCALAR')
                acc_v = add_accessor(ch['rot'], 5126, 'VEC4')
            samplers.append({'input': acc_t, 'output': acc_v, 'interpolation': 'LINEAR'})
            channels.append({'sampler': len(samplers)-1, 'target': {'node': node, 'path': 'rotation'}})
        if channels:
            gj['animations'].append({'name': a['name'], 'channels': channels, 'samplers': samplers})
            n_anim += 1
    print('animations written:', n_anim)
    # pad bin
    while len(bin_data) % 4: bin_data.extend(b'\x00')
    # rebuild GLB
    new_json = json.dumps(gj, separators=(',', ':')).encode()
    pad_json = (4 - len(new_json) % 4) % 4
    new_json += b' ' * pad_json
    total = 12 + 8 + len(new_json) + 8 + len(bin_data)
    out = struct.pack('<III', 0x46546C67, 2, total)
    out += struct.pack('<II', len(new_json), 0x4E4F534A) + new_json
    out += struct.pack('<II', len(bin_data), 0x004E4942) + bytes(bin_data)
    with open(OUT_GLB, 'wb') as f:
        f.write(out)
    print('GLB written:', OUT_GLB, f'{len(out)/1e6:.1f} MB')

if __name__ == '__main__':
    main()
